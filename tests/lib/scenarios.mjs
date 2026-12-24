/* 保存与冲突的场景测试（HB-004）：关页、刷新、多个标签页、同步。
 * 每个场景返回失败说明的数组，空数组表示通过。所有数据都是虚构的。
 * 「不丢」的标准：改动要么在存储的布局里，要么在冲突副本 layoutConflicts 里，并且有提示。 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openHomebase } from './hb.mjs';
import { toJson } from './json.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
// 现在的版本号（manifest.json）：模板目录按它生成，测试里「当前版本」都用它，改版本号时不用改测试
const APPV = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'extension', 'manifest.json'), 'utf8')).version;
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const typical = () => JSON.parse(readFileSync(join(FIX, 'v4-typical.json'), 'utf8')).seed;

/* 页面里用的小工具（注入到 eval 里） */
const H = `
  const H = {
    note: () => { let n = null; walk(root, x => { if (!n && x.type === 'note') n = x; }); return n; },
    /* 和用户在便签里打字一样：触发真实的 input 事件 */
    type: (text) => { const n = H.note(); const ta = document.querySelector('.node[data-id="' + n.id + '"] textarea'); ta.value = text; ta.dispatchEvent(new Event('input', { bubbles: true })); },
    stored: () => JSON.stringify(__hbMock.local.layout || null),
    conflicts: () => JSON.stringify(__hbMock.local.layoutConflicts || []),
    syncText: () => { const s = __hbMock.sync; if (!s.syncMeta) return ''; let t = ''; for (let i = 0; i < s.syncMeta.n; i++) t += s['sync_' + i] || ''; return t; },
    toast: () => document.querySelector('.toast')?.textContent || '',
    /* 导出：拦下 exportCfg 生成的文件内容 */
    exportNow: async () => {
      let blob = null; const orig = URL.createObjectURL;
      URL.createObjectURL = (b) => { blob = b; return orig.call(URL, b); };
      try { exportCfg(); } finally { URL.createObjectURL = orig; }
      return blob ? await blob.text() : null;
    },
    /* 导入：和用户在文件选择框里选了文件一样 */
    importText: async (text) => {
      importCfg();
      const fp = document.querySelector('#filePick'), dt = new DataTransfer();
      dt.items.add(new File([text], 'backup.json', { type: 'application/json' }));
      fp.files = dt.files; fp.onchange();
      // 导入前先显示会改变什么（HB-036）：和用户一样按「导入」
      for (let i = 0; i < 20; i++) {
        const go = [...document.querySelectorAll('.overlay:not([inert]) .gcard .row button')].find(x => x.textContent === '导入');
        if (go) { go.click(); break; }
        if (document.querySelector('.toast')?.textContent.includes('导入失败')) break;
        await new Promise(r => setTimeout(r, 50));
      }
      await new Promise(r => setTimeout(r, 600));
    },
    /* 本地存储里会被导入改动的部分 */
    saved: () => { const l = __hbMock.local; return JSON.stringify({ layout: l.layout && { page: l.layout.page, root: l.layout.root }, bgImage: l.bgImage || '', avatarImage: l.avatarImage || '', myTpl: l.myTpl || [] }); },
    memory: () => JSON.stringify({ page, root, bgImage, avatarImage, myTpl }),
    errorShown: () => [...document.querySelectorAll('#sideBody .hint, .toast')].map(e => e.textContent).join(' | '),
    /* 编辑 › 页面 里的主题按钮（HB-008） */
    themes: async () => { setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 100)); return [...document.querySelectorAll('#side .tcards.themes button')]; },
    themeBtn: async (id) => { const t = HBTheme.BUILTIN.find(x => x.id === id); return (await H.themes()).find(b => b.querySelector('.tc-n')?.textContent === i18n(t.name)); },
    /* 视觉字段以外的一切：模块树、其他设置 */
    nonTheme: () => { const p = { ...page }; for (const k of HBTheme.THEME_KEYS) delete p[k]; return JSON.stringify({ p, root }); },
    /* 主题库（HB-016）：导入主题文件、拦下导出的文件、按文字找侧栏按钮 */
    importTheme: async (text) => {
      importTheme();
      const fp = document.querySelector('#filePick'), dt = new DataTransfer();
      dt.items.add(new File([text], 'theme.json', { type: 'application/json' }));
      fp.files = dt.files; fp.onchange();
      await new Promise(r => setTimeout(r, 400));
    },
    grab: async (fn) => {
      let blob = null; const orig = URL.createObjectURL, click = HTMLAnchorElement.prototype.click;
      URL.createObjectURL = (b) => { blob = b; return orig.call(URL, b); };
      HTMLAnchorElement.prototype.click = function () {};
      try { await fn(); } finally { URL.createObjectURL = orig; HTMLAnchorElement.prototype.click = click; }
      return blob ? JSON.parse(await blob.text()) : null;
    },
    sideBtn: (text) => [...document.querySelectorAll('#side button')].find(b => b.textContent.trim() === i18n(text)),
    mine: () => [...document.querySelectorAll('#side .tcards.mine .tcard')],
    look: () => JSON.stringify(HBTheme.extract(page)),
    shown: () => { const cs = getComputedStyle(document.documentElement); return JSON.stringify({ mode: document.documentElement.dataset.mode, font: cs.getPropertyValue('--font').trim(), accent: cs.getPropertyValue('--accent').trim() }); },
    openTemplates: () => { setEditing(true); tab = 'block'; addOpen = true; renderSide(); return document.querySelectorAll('.tpl').length; },
  };`;
const inPage = (page, body) => page.eval(`(async () => { ${H}\n${body} })()`);
/* 读模拟存储：从 localStorage 取（关掉的页面写进去的也算） */
const storage = (page) => page.eval(`JSON.parse(localStorage.getItem('__hbMock'))`);
const has = (obj, text) => JSON.stringify(obj ?? null).includes(text);

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PNG2 = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
/* 准备一个有背景图、头像、模板和便签内容的配置 */
const RICH = `
  bgImage = '${PNG}'; page.bgType = 'image'; avatarImage = '${PNG2}'; H.type('备份里的便签');
  myTpl = [{ id: 't1', name: '我的模板一', at: 1, node: { type: 'note', text: '模板里的字' } }];
  await chrome.storage.local.set({ bgImage, avatarImage, myTpl }); flushSave();
  await new Promise(r => setTimeout(r, 300));`;

/* 真实拖动（HB-020）：用 CDP 截下浏览器自己的拖动，再一步步 dragOver，最后 drop 或 dragCancel（= 按 Esc）。
 * steps：[{ x, y, probe? }]，probe 是在这一步之后在页面里执行的表达式，结果按顺序返回 */
async function realDrag(a, from, steps, end = 'drop') {
  await a.send('Input.setInterceptDrags', { enabled: true });
  const got = a.waitEvent('Input.dragIntercepted', 5000);
  got.catch(() => {}); // 下面几步慢时超时可能先到：先挂上处理，免得没处理的拒绝让整个测试进程退出；结果照样在下面 await 时报出来
  await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x, y: from.y });
  await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: from.x, y: from.y, button: 'left', buttons: 1, clickCount: 1 });
  for (let k = 1; k <= 6; k++) await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: from.x + k * 4, y: from.y + k * 4, button: 'left', buttons: 1 });
  let data;
  try { ({ data } = await got); } catch (e) {
    await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: from.x, y: from.y, button: 'left' });
    await a.send('Input.setInterceptDrags', { enabled: false });
    throw new Error(`没拖起来（${from.x},${from.y} 处是 ${await a.eval(`(() => { const e = document.elementFromPoint(${from.x}, ${from.y}); return e ? __hbA11y.desc(e) : '无'; })()`)}）`);
  }
  const D = (type, p) => a.send('Input.dispatchDragEvent', { type, x: p.x, y: p.y, data });
  const out = []; let last = steps[0];
  await D('dragEnter', last);
  for (const st of steps) { await D('dragOver', st); await D('dragOver', st); last = st; if (st.probe) out.push(await a.eval(st.probe)); }
  await D(end === 'cancel' ? 'dragCancel' : 'drop', last);
  await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: last.x, y: last.y, button: 'left' });
  await a.send('Input.setInterceptDrags', { enabled: false });
  await sleep(250);
  return out;
}
/* 拖动中的提示状态 */
const DRAG_STATE = `JSON.stringify((() => {
  const c = document.querySelector('#dropChip'), l = document.querySelector('#dropLine');
  const P = drag?.at ? HBTree.planMove(root, drag.id, drag.at.tid, drag.at.zone, peekTab) : null;
  return { chip: c && !c.hidden ? c.innerText : '', bad: !!c?.classList.contains('bad'), line: l && !l.hidden ? l.getBoundingClientRect().toJSON() : null,
    host: [...document.querySelectorAll('.dz-host')].map(x => x.dataset.id), at: drag?.at || null, plan: P && { host: P.host.id, hostName: nodeName(P.host), index: P.index },
    marks: [...document.querySelectorAll('.dz-before,.dz-after,.dz-in')].map(x => x.dataset.id + ':' + [...x.classList].find(c => c.startsWith('dz-'))),
    chipBox: c && !c.hidden ? c.getBoundingClientRect().toJSON() : null, low: c && !c.hidden ? __hbA11y.lowContrast(c) : [] };
})())`;

export const SCENARIOS = [
  {
    name: 'save-close-fast',
    desc: '在便签里打字后马上关掉标签页（250 ms 的保存延迟还没到）：重新打开时文字还在',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await inPage(a, `H.type('关页前打的字')`);
      await a.close({ keepContext: true });
      const { page: c } = await openHomebase(b, origin, { context: a.ctx });
      try {
        const text = await inPage(c, `return H.note().text`);
        return text === '关页前打的字' ? [] : [`重新打开后便签是「${text}」，关页前打的字丢了`];
      } finally { await c.close(); }
    },
  },
  {
    name: 'save-reload-fast',
    desc: '在便签里打字后马上刷新：文字还在',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, `H.type('刷新前打的字')`);
        await openHomebase(b, origin, { page: a });
        const text = await inPage(a, `return H.note().text`);
        return text === '刷新前打的字' ? [] : [`刷新后便签是「${text}」，刷新前打的字丢了`];
      } finally { await a.close(); }
    },
  },
  {
    name: 'sync-close-fast',
    desc: '改完 1 秒内关掉标签页（同步要等 4 秒才推送）：改动也要推送到同步，别的设备才能看到',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await inPage(a, `H.type('要同步的字'); await new Promise(r => setTimeout(r, 500));`);
      await a.close({ keepContext: true });
      await sleep(300);
      const { page: c } = await openHomebase(b, origin, { context: a.ctx });
      try {
        const st = await storage(c);
        let t = ''; for (let i = 0; i < (st.sync.syncMeta?.n || 0); i++) t += st.sync['sync_' + i] || '';
        let o = null; try { o = JSON.parse(t); } catch (_) {}
        return has(o, '要同步的字') ? [] : ['关页时改动没有推送到同步'];
      } finally { await c.close(); }
    },
  },
  {
    name: 'tabs-editing-conflict',
    desc: '两个标签页：A 在编辑模式里，B 改了便签；之后 A 改了页面标题并保存。B 的改动不能悄悄丢掉',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const { page: bb } = await openHomebase(b, origin, { context: a.ctx });
      try {
        await inPage(a, `setEditing(true)`);
        await inPage(bb, `H.type('B 写的便签'); flushSave();`);
        // 等 A 收到 B 存的那一份（完整回归时事件可能晚于固定的 400 ms，那样测的就不是「编辑时收到别处的改动」了）
        for (let t = 0; t < 30 && !(await inPage(a, `return !!extLocal`)); t++) await sleep(100);
        await inPage(a, `page.title = 'A 改的标题'; flushSave();`);
        await sleep(600);
        let st = await storage(a); const fails = [];
        if (!has(st.local.layout, 'A 改的标题')) fails.push('A 的改动没有保存');
        if (!has(st.local.layout, 'B 写的便签') && !has(st.local.layoutConflicts, 'B 写的便签')) fails.push('B 的改动被悄悄覆盖了：存储和冲突副本里都没有');
        else if (!has(st.local.layout, 'B 写的便签') && !(await inPage(a, `return H.toast()`))) fails.push('B 的改动存成了副本，但 A 没有任何提示');
        if (fails.length) return fails;
        // 点提示里的「换成那一份」：A 换成 B 的版本，A 自己的这一份也存成副本；撤销能换回来
        await inPage(a, `document.querySelector('.toast button').click()`);
        await sleep(500);
        st = await storage(a);
        if (await inPage(a, `return H.note().text`) !== 'B 写的便签') fails.push('点「换成那一份」后没有换成 B 的版本');
        if (!has(st.local.layout, 'B 写的便签')) fails.push('换过去之后没有保存');
        if (!has(st.local.layoutConflicts, 'A 改的标题')) fails.push('换过去之后，A 原来的版本没有存成副本');
        await inPage(a, `undo()`);
        await sleep(400);
        if (await inPage(a, `return page.title`) !== 'A 改的标题') fails.push('撤销后没有换回 A 的版本');
        return fails;
      } finally { await bb.close({ keepContext: true }); await a.close(); }
    },
  },
  {
    name: 'tabs-typing-conflict',
    desc: '两个标签页：A 正在便签里打字（还没保存），B 这时保存了别的改动。A 打的字和 B 的改动都不能悄悄丢掉',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const { page: bb } = await openHomebase(b, origin, { context: a.ctx });
      try {
        await a.front();
        await inPage(a, `H.type('A 正在打的字')`);
        await inPage(bb, `page.title = 'B 改的标题'; flushSave();`);
        await sleep(900);
        const st = await storage(a), fails = [];
        const kept = (t) => has(st.local.layout, t) || has(st.local.layoutConflicts, t);
        if (!kept('A 正在打的字')) fails.push('A 打的字丢了');
        if (!kept('B 改的标题')) fails.push('B 的改动丢了');
        return fails;
      } finally { await bb.close({ keepContext: true }); await a.close(); }
    },
  },
  {
    name: 'tabs-exit-editing',
    desc: '两个标签页：A 在编辑模式里什么都没改，B 改了便签；A 退出编辑后应显示 B 的版本，不产生冲突',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const { page: bb } = await openHomebase(b, origin, { context: a.ctx });
      try {
        await inPage(a, `setEditing(true)`);
        await inPage(bb, `H.type('B 的新内容'); flushSave();`);
        await sleep(400);
        await inPage(a, `setEditing(false)`);
        await sleep(400);
        const fails = [], st = await storage(a);
        const text = await inPage(a, `return H.note().text`);
        if (text !== 'B 的新内容') fails.push(`A 退出编辑后显示的是旧内容「${text}」，之后 A 一保存就会覆盖 B`);
        if ((st.local.layoutConflicts || []).length) fails.push('没有冲突却产生了冲突副本');
        return fails;
      } finally { await bb.close({ keepContext: true }); await a.close(); }
    },
  },
  {
    name: 'sync-unpushed-conflict',
    desc: '这台设备刚改完（还没推送到同步），另一台设备的新版本同步过来了：这台设备的改动不能悄悄丢掉',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, `H.type('这台设备没推送的字'); flushSave();`);
        await sleep(300);
        // 另一台设备推送了更新的版本
        await inPage(a, `
          const o = JSON.parse(JSON.stringify({ v: 4, page, root }));
          (function w(n) { if (n.type === 'note') n.text = '另一台设备的字'; (n.kids || []).forEach(w); })(o.root);
          const s = JSON.stringify(o), parts = []; for (let i = 0; i < s.length; i += 3800) parts.push(s.slice(i, i + 3800));
          const x = { syncMeta: { n: parts.length, savedAt: Date.now() + 1000 } }; parts.forEach((p, i) => { x['sync_' + i] = p; });
          await chrome.storage.sync.set(x);`);
        await sleep(800);
        const st = await storage(a), fails = [];
        const kept = (t) => has(st.local.layout, t) || has(st.local.layoutConflicts, t);
        if (!kept('这台设备没推送的字')) fails.push('这台设备没推送的改动被同步来的版本悄悄覆盖了');
        if (!kept('另一台设备的字')) fails.push('另一台设备的改动丢了');
        if (!(await inPage(a, `return H.toast()`))) fails.push('发生冲突但没有提示');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'sync-startup-conflict',
    desc: '打开时：本地有没推送的改动，同步里有更新的版本。显示新版本，本地的改动存成副本；再刷新不重复产生副本',
    async run(b, origin) {
      const seed = typical(), L = seed.local.layout;
      const T0 = L.savedAt, edit = (o, t) => { (function w(n) { if (n.type === 'note') n.text = t; (n.kids || []).forEach(w); })(o.root); return o; };
      const local = edit(JSON.parse(JSON.stringify(L)), '本地没推送的字'); local.savedAt = T0 + 2000;
      const remote = edit({ v: 4, page: L.page, root: JSON.parse(JSON.stringify(L.root)) }, '同步来的新字');
      const s = JSON.stringify(remote), parts = []; for (let i = 0; i < s.length; i += 3800) parts.push(s.slice(i, i + 3800));
      const sync = { syncMeta: { n: parts.length, savedAt: T0 + 5000 } }; parts.forEach((p, i) => { sync['sync_' + i] = p; });
      const { page: a } = await openHomebase(b, origin, { seed: { ...seed, local: { ...seed.local, layout: local, syncPushedAt: T0 }, sync } });
      try {
        await sleep(600);
        const fails = [];
        const text = await inPage(a, `return H.note().text`);
        if (text !== '同步来的新字') fails.push(`显示的是「${text}」，应该是同步来的新版本`);
        let st = await storage(a);
        if (!has(st.local.layoutConflicts, '本地没推送的字')) fails.push('本地没推送的改动没有存成副本');
        await openHomebase(b, origin, { page: a });
        await sleep(600);
        st = await storage(a);
        if ((st.local.layoutConflicts || []).length > 1) fails.push(`刷新后又产生了副本：共 ${st.local.layoutConflicts.length} 个`);
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'backup-roundtrip',
    desc: '导出完整备份，在全新的浏览器里导入：布局、便签内容、背景图、头像、我的模板都要一样',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      let file, before;
      try {
        file = await inPage(a, `${RICH} return await H.exportNow();`);
        before = JSON.parse(await inPage(a, `return H.saved()`));
      } finally { await a.close(); }
      if (!file) return ['导出没有生成文件'];
      const { page: c } = await openHomebase(b, origin, { seed: {} });
      try {
        await inPage(c, `await H.importText(${JSON.stringify(file)})`);
        const after = JSON.parse(await inPage(c, `return H.saved()`)), fails = [];
        if (!has(after.layout, '备份里的便签')) fails.push('便签内容没有导入');
        if (after.bgImage !== before.bgImage) fails.push('背景图没有导入');
        if (after.avatarImage !== before.avatarImage) fails.push('头像没有导入（备份里没有头像）');
        if (JSON.stringify(after.myTpl) !== JSON.stringify(before.myTpl)) fails.push('我的模板没有导入');
        if (JSON.stringify(after.layout.page) !== JSON.stringify(before.layout.page)) fails.push('页面设置和导出前不一样');
        return fails;
      } finally { await c.close(); }
    },
  },
  {
    name: 'backup-import-garbage',
    desc: '导入不是 Homebase 备份的文件（乱码、别的应用、单个模块、嵌套 5000 层）：当前配置一点都不变，并提示导入失败',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, RICH);
        let deep = { id: 'x', type: 'note' }; for (let i = 0; i < 5000; i++) deep = { id: 'b' + i, type: 'box', kids: [deep] };
        const files = {
          '不是 JSON': 'this is not json {',
          '数组': '[1,2,3]',
          '别的应用的文件': JSON.stringify({ app: 'OtherApp', v: 4, root: { id: 'root', type: 'box', kids: [{ type: 'note', text: '别的应用' }] } }),
          '单个模块的文件': JSON.stringify({ app: 'Homebase', kind: 'module', v: 4, node: { type: 'note', text: 'x' }, root: { id: 'root', type: 'box', kids: [] } }),
          '嵌套 5000 层': toJson({ app: 'Homebase', v: 4, root: deep }),
        };
        const fails = [];
        for (const [label, text] of Object.entries(files)) {
          const s0 = await inPage(a, `return H.saved()`), m0 = await inPage(a, `return H.memory()`);
          await inPage(a, `document.querySelectorAll('.toast').forEach(t => t.remove()); await H.importText(${JSON.stringify(text)})`);
          await sleep(300);
          if (await inPage(a, `return H.saved()`) !== s0) fails.push(`${label}：存储里的配置被改动了`);
          if (await inPage(a, `return H.memory()`) !== m0) fails.push(`${label}：页面上的配置被改动了`);
          if (!/导入失败/.test(await inPage(a, `return H.errorShown()`))) fails.push(`${label}：没有提示导入失败`);
        }
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'backup-import-bad-parts',
    desc: '备份里布局是好的，但背景图是远程地址、头像是 javascript:、模板里有坏项：布局照常导入，坏的部分不导入，模板列表能正常打开',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, RICH);
        const file = JSON.parse(await inPage(a, `return await H.exportNow();`));
        file.bgImage = 'https://tracker.example.com/pixel.png';
        file.avatarImage = 'javascript:alert(1)';
        file.myTpl = [null, {}, { name: '没有 node' }, { id: 't2', name: '好的模板', at: 2, node: { type: 'clock' } }];
        (function w(n) { if (n.type === 'note') n.text = '新导入的便签'; (n.kids || []).forEach(w); })(file.root);
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(file))})`);
        const after = JSON.parse(await inPage(a, `return H.saved()`)), fails = [];
        if (!has(after.layout, '新导入的便签')) fails.push('布局没有导入');
        if (after.bgImage !== PNG) fails.push(`背景图变成了「${String(after.bgImage).slice(0, 50)}」，应保留原来的`);
        if (after.avatarImage !== PNG2) fails.push(`头像变成了「${String(after.avatarImage).slice(0, 50)}」，应保留原来的`);
        if (!(Array.isArray(after.myTpl) && after.myTpl.length === 1 && after.myTpl[0].name === '好的模板')) fails.push('存下来的模板里还有坏项：' + JSON.stringify(after.myTpl).slice(0, 80));
        try { const n = await inPage(a, `return H.openTemplates()`); if (n !== 1) fails.push(`模板列表显示了 ${n} 项`); }
        catch (e) { fails.push('打开模板列表出错：' + e.message.split('\n')[0]); }
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'backup-import-atomic',
    desc: '导入时写入存储失败（比如空间不够）：页面和存储里的配置都保持导入前的样子，并提示失败',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, RICH);
        const file = JSON.parse(await inPage(a, `return await H.exportNow();`));
        (function w(n) { if (n.type === 'note') n.text = '导入失败时不该出现'; (n.kids || []).forEach(w); })(file.root);
        file.bgImage = '${PNG2}'.replace('$' + '{PNG2}', '');
        const s0 = await inPage(a, `return H.saved()`), m0 = await inPage(a, `return H.memory()`);
        // 之后的写入都失败，模拟存储空间不够
        await inPage(a, `window.__realSet = chrome.storage.local.set; chrome.storage.local.set = () => Promise.reject(new Error('QUOTA_BYTES quota exceeded'));`);
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(file))})`);
        await sleep(500);
        const fails = [];
        if (await inPage(a, `return H.saved()`) !== s0) fails.push('存储里的配置被改了一部分');
        if (await inPage(a, `return H.memory()`) !== m0) fails.push('页面上已经换成了导入的配置，但存储里没有，刷新后就会不一致');
        if (!/导入失败/.test(await inPage(a, `return H.errorShown()`))) fails.push('没有提示导入失败');
        await inPage(a, `chrome.storage.local.set = window.__realSet;`);
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'backup-import-undo',
    desc: '导入成功后可以撤销整个导入：布局、背景图、头像、模板都回到导入前',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, RICH);
        const file = JSON.parse(await inPage(a, `return await H.exportNow();`));
        (function w(n) { if (n.type === 'note') n.text = '要被撤销的导入'; (n.kids || []).forEach(w); })(file.root);
        file.bgImage = ''; file.avatarImage = ''; file.myTpl = [];
        const s0 = await inPage(a, `return H.saved()`);
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(file))})`);
        const fails = [];
        if (!has(JSON.parse(await inPage(a, `return H.saved()`)).layout, '要被撤销的导入')) return ['导入没有成功'];
        const btn = await inPage(a, `const b = document.querySelector('.toast button'); if (b) b.click(); return b ? b.textContent : ''`);
        if (!btn) return ['导入后没有「撤销」的按钮'];
        await sleep(600);
        if (await inPage(a, `return H.saved()`) !== s0) fails.push('撤销后存储里的配置没有完全回到导入前');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'perm-without-history-topsites',
    desc: '没有 history、topSites 权限（API 不存在）：全新安装和已有布局都能正常打开，搜索框能用，「最常访问」给出说明而不是报错',
    async run(b, origin) {
      const fails = [];
      for (const [label, seed] of [['全新安装', { without: ['history', 'topSites'] }], ['已有布局', { ...typical(), without: ['history', 'topSites'] }]]) {
        const { page: a, ready } = await openHomebase(b, origin, { seed });
        try {
          if (ready == null) { fails.push(`${label}：没有完成渲染`); continue; }
          const r = await inPage(a, `
            const inp = document.querySelector('.node[data-type=search] input');
            inp.focus(); inp.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
            inp.value = 'exa'; inp.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(r => setTimeout(r, 400));
            findRole('main').kids.push(mk('shortcuts', { source: 'top' })); save(); render();
            await new Promise(r => setTimeout(r, 400));
            return { search: !!inp, hasChrome: [typeof chrome.history, typeof chrome.topSites], top: document.querySelector('.node[data-type=shortcuts]:last-of-type')?.textContent || '' };`);
          if (!r.search) fails.push(`${label}：没有搜索框`);
          if (r.hasChrome.join() !== 'undefined,undefined') fails.push(`${label}：模拟没有生效`);
          const errs = a.errors.filter(e => !/favicon|404/.test(e));
          if (errs.length) fails.push(`${label}：页面报错 ${errs.slice(0, 2).join(' | ').slice(0, 160)}`);
        } finally { await a.close(); }
      }
      return fails;
    },
  },
  {
    name: 'perm-rss-denied',
    desc: '新闻模块要访问订阅源的网站，用户在权限对话框里拒绝：新闻模块显示「允许读取」按钮，其他模块照常，没有报错',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: { ...typical(), granted: [], deny: true } });
      try {
        const fails = [];
        const before = await inPage(a, `return !!document.querySelector('.node[data-type=rss] .hb-btn')`);
        if (!before) fails.push('没有授权时，新闻模块没有显示「允许读取」按钮');
        await inPage(a, `document.querySelector('.node[data-type=rss] .hb-btn')?.click(); await new Promise(r => setTimeout(r, 500));`);
        const after = await inPage(a, `return { btn: !!document.querySelector('.node[data-type=rss] .hb-btn'), search: !!document.querySelector('.node[data-type=search] input'), granted: __hbMock.granted.length }`);
        if (!after.btn) fails.push('拒绝后「允许读取」按钮不见了，没法再授权');
        if (!after.search) fails.push('拒绝后搜索框不见了');
        if (after.granted) fails.push('拒绝了却记成已授权');
        if (a.errors.length) fails.push('页面报错：' + a.errors.slice(0, 2).join(' | ').slice(0, 160));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'perm-grant-optional',
    desc: 'history、topSites 是可选权限：搜索模块设置里、「最常访问」模块里都有「允许」按钮；允许后内容出现、按钮消失；拒绝时按钮还在，没有报错',
    async run(b, origin) {
      const fails = [];
      for (const deny of [false, true]) {
        const label = deny ? '拒绝' : '允许';
        const { page: a } = await openHomebase(b, origin, { seed: { ...typical(), without: ['history', 'topSites'], deny } });
        try {
          const r = await inPage(a, `
            const W = (ms) => new Promise(r => setTimeout(r, ms));
            const out = {};
            // 「最常访问」模块
            const sc = mk('shortcuts', { source: 'top' }); findRole('main').kids.push(sc); save(); render(); await W(400);
            const tile = () => document.querySelectorAll('.node[data-id="' + sc.id + '"] a.tile:not(.add)').length;
            const btn = document.querySelector('.node[data-id="' + sc.id + '"] .hb-btn');
            out.topBtn = !!btn; out.tilesBefore = tile();
            btn?.click(); await W(500);
            out.tilesAfter = tile(); out.topBtnAfter = !!document.querySelector('.node[data-id="' + sc.id + '"] .hb-btn');
            // 搜索模块的设置
            setEditing(true); await W(200);
            const s = findRole('main').kids.find(k => k.type === 'search') || (() => { let x; walk(root, n => { if (!x && n.type === 'search') x = n; }); return x; })();
            select(s.id); tab = 'block'; renderSide(); await W(200);
            const pb = () => document.querySelector('#sideBody .perm button');
            out.histBtn = !!pb(); pb()?.click(); await W(500);
            out.histBtnAfter = !!pb(); out.history = typeof chrome.history;
            setEditing(false);
            return out;`);
          if (!r.topBtn) fails.push(`${label}：「最常访问」没有授权时没有「允许读取」按钮`);
          if (!r.histBtn) fails.push(`${label}：搜索模块设置里没有「允许」按钮`);
          if (!deny) {
            if (!(r.tilesAfter > 0) || r.topBtnAfter) fails.push(`允许后「最常访问」没有显示网站（${r.tilesBefore} → ${r.tilesAfter}）`);
            if (r.histBtnAfter || r.history !== 'object') fails.push('允许读取浏览记录后按钮还在，或 API 还不能用');
          } else {
            if (!r.topBtnAfter || !r.histBtnAfter) fails.push('拒绝后「允许」按钮不见了，没法再授权');
            if (r.history !== 'undefined') fails.push('拒绝了 API 却能用');
          }
          if (a.errors.length) fails.push(`${label}：页面报错 ` + a.errors.slice(0, 2).join(' | ').slice(0, 160));
        } finally { await a.close(); }
      }
      return fails;
    },
  },
  {
    name: 'sync-too-big',
    desc: '布局超过 Chrome 同步的上限（100 KB）：不写同步（原来的同步数据不被改坏），改动照常存在本地，并提示用户；同步面板里能看到大小',
    async run(b, origin) {
      const seed = JSON.parse(readFileSync(join(FIX, 'v4-big-100.json'), 'utf8')).seed;
      const { page: a } = await openHomebase(b, origin, { seed });
      try {
        const fails = [];
        // 先正常同步一次，记下同步里的内容
        await inPage(a, `await pushSync(); await new Promise(r => setTimeout(r, 300));`);
        const sync0 = await inPage(a, `return JSON.stringify(__hbMock.sync)`);
        if (!sync0.includes('syncMeta')) fails.push('正常大小时没有同步');
        // 加一张很长的中文便签，超过上限
        await inPage(a, `document.querySelectorAll('.toast').forEach(t => t.remove());
          findRole('main').kids.push(mk('note', { text: '很长的中文便签'.repeat(800) })); flushSave(); await pushSync(); await new Promise(r => setTimeout(r, 400));`);
        if (await inPage(a, `return JSON.stringify(__hbMock.sync)`) !== sync0) fails.push('超出上限时同步里的数据被改动了');
        if (!(await inPage(a, `return H.stored()`)).includes('很长的中文便签')) fails.push('改动没有存在本地');
        if (!/同步/.test(await inPage(a, `return H.toast()`))) fails.push('超出上限时没有任何提示');
        const panel = await inPage(a, `setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 100)); return document.querySelector('#sideBody')?.textContent || ''`);
        if (!/KB/.test(panel) || !/100 KB/.test(panel)) fails.push('同步面板里看不到占用的大小和上限');
        // 再保存几次：不应该每次都弹提示
        const toasts = await inPage(a, `setEditing(false); let n = 0;
          for (let i = 0; i < 3; i++) { document.querySelectorAll('.toast').forEach(t => t.remove()); H.type('x' + i); flushSave(); await pushSync(); if (document.querySelector('.toast')) n++; }
          return n;`);
        if (toasts) fails.push(`布局一直太大时，每次保存都弹提示（${toasts} 次）`);
        // 删掉长便签后恢复同步
        await inPage(a, `const m = findRole('main'); m.kids = m.kids.filter(k => !(k.type === 'note' && (k.lay.text || k.text || '').length > 1000 || JSON.stringify(k).includes('很长的中文便签'))); flushSave(); await pushSync(); await new Promise(r => setTimeout(r, 300));`);
        let o = null; try { o = JSON.parse(await inPage(a, `return H.syncText()`)); } catch (_) {}
        if (!has(o, 'x2')) fails.push('删掉长便签后没有恢复同步');
        if (!/恢复/.test(await inPage(a, `return H.toast()`))) fails.push('恢复同步时没有提示');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'sync-retry',
    desc: '写入同步失败（限流等）：稍后自动重试，成功后同步里是最新的布局',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await inPage(a, `if (window.HBSync) HBSync.retryDelay = () => 300;
          __hbSyncFail({ error: 'Resource::kMaxWriteOperationsPerMinute quota exceeded', times: 1 });
          H.type('重试后要同步的字'); flushSave(); await pushSync(); await new Promise(r => setTimeout(r, 1500));`);
        const t = await inPage(a, `return H.syncText()`);
        let o = null; try { o = JSON.parse(t); } catch (_) {}
        return has(o, '重试后要同步的字') ? [] : ['写入失败后没有重试，同步里还是旧的布局'];
      } finally { await a.close(); }
    },
  },
  {
    name: 'sync-off',
    desc: '关掉同步后，改动只存在本地、不写同步；再打开时马上推送',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        await inPage(a, `await pushSync(); await new Promise(r => setTimeout(r, 300)); page.sync = false; save(); flushSave();`);
        const sync0 = await inPage(a, `return JSON.stringify(__hbMock.sync)`);
        await inPage(a, `H.type('关掉同步时写的'); flushSave(); await pushSync(); document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 500));`);
        if (await inPage(a, `return JSON.stringify(__hbMock.sync)`) !== sync0) fails.push('关掉同步后还在写同步');
        if (!(await inPage(a, `return H.stored()`)).includes('关掉同步时写的')) fails.push('关掉同步后改动没有存在本地');
        await inPage(a, `page.sync = true; flushSave(); await pushSync(); await new Promise(r => setTimeout(r, 300));`);
        let o = null; try { o = JSON.parse(await inPage(a, `return H.syncText()`)); } catch (_) {}
        if (!has(o, '关掉同步时写的')) fails.push('重新打开同步后没有推送');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'safe-bad-css',
    desc: '自定义 CSS 把整个页面（包括编辑按钮）藏起来了：用安全模式打开能看到页面，可以停用这段 CSS（不删掉它），退出后正常显示',
    async run(b, origin) {
      const seed = typical(); const BAD = 'body > * { display: none !important }';
      seed.local.layout.page.css = BAD;
      const fails = [];
      const { page: a } = await openHomebase(b, origin, { seed });
      const visible = (p) => inPage(p, `const r = document.querySelector('#page')?.getBoundingClientRect(); return !!r && r.height > 0`);
      try {
        if (await visible(a)) fails.push('（复现失败）这段 CSS 没有把页面藏起来');
        const s = await openHomebase(b, origin, { context: a.ctx, path: 'index.html?safe' });
        try {
          const st = await inPage(s.page, `return { vis: (() => { const r = document.querySelector('#page').getBoundingClientRect(); return r.height > 0; })(), bar: document.querySelector('#safeBar')?.textContent || '', css: document.querySelector('#userCss')?.textContent || '' }`);
          if (!st.vis) fails.push('安全模式下页面还是看不见');
          if (!st.bar) fails.push('安全模式没有提示条');
          if (st.css) fails.push('安全模式下自定义 CSS 还在生效');
          await inPage(s.page, `[...document.querySelectorAll('#safeBar button')].find(b => /停用/.test(b.textContent))?.click(); await new Promise(r => setTimeout(r, 600));`);
          const pg = JSON.parse(await inPage(s.page, `return JSON.stringify(__hbMock.local.layout.page)`));
          if (pg.css !== BAD) fails.push('停用时把自定义 CSS 删掉了');
          if (pg.cssOff !== true) fails.push('没有办法停用自定义 CSS');
        } finally { await s.page.close({ keepContext: true }); }
        const n = await openHomebase(b, origin, { context: a.ctx });
        try { if (!(await visible(n.page))) fails.push('停用 CSS 后正常打开，页面还是看不见'); }
        finally { await n.page.close({ keepContext: true }); }
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'safe-auto',
    desc: '连续两次启动没完成（页面崩溃）：下一次自动用安全模式打开；正常启动后计数清零',
    async run(b, origin) {
      const fails = [];
      const { page: a } = await openHomebase(b, origin, { seed: { ...typical(), ls: { hbBootFail: '2' } } });
      try {
        if (!(await inPage(a, `return !!document.querySelector('#safeBar')`))) fails.push('连续启动失败后没有进入安全模式');
        if ((await inPage(a, `return localStorage.getItem('hbBootFail')`)) !== '0') fails.push('启动完成后没有清零失败计数');
      } finally { await a.close(); }
      const { page: c } = await openHomebase(b, origin, { seed: typical() });
      try { if (await inPage(c, `return !!document.querySelector('#safeBar')`)) fails.push('正常情况下也进了安全模式'); }
      finally { await c.close(); }
      return fails;
    },
  },
  {
    name: 'snapshot-restore',
    desc: '套用布局模板、恢复默认之后（甚至刷新了页面），能在「更多 → 以前的版本」里找回原来的布局和背景图；恢复后可以撤销',
    async run(b, origin) {
      const seed = typical(); seed.local.bgImage = 'data:image/png;base64,iVBORw0KGgo=';
      const { page: a } = await openHomebase(b, origin, { seed });
      try {
        const fails = [];
        const orig = await inPage(a, `return JSON.stringify(root)`);
        // 套用布局模板，再恢复默认（点两次确认）
        await inPage(a, `setEditing(true); selId = null; tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 100));
          document.querySelector('#sideBody .btns button')?.click(); await new Promise(r => setTimeout(r, 300));
          tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 100));
          const r = [...document.querySelectorAll('#sideBody button')].find(b => b.textContent === '恢复默认'); r.click(); r.click();
          await new Promise(r => setTimeout(r, 500)); setEditing(false); flushSave(); await new Promise(r => setTimeout(r, 300));`);
        if (await inPage(a, `return JSON.stringify(root)`) === orig) fails.push('（复现失败）布局没有变');
        await a.reload(); await inPage(a, `await __hbWaitReady(); return 1`);
        const list = await inPage(a, `setEditing(true); selId = null; tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 300));
          return [...document.querySelectorAll('#snapList li')].map(li => li.textContent)`);
        if (!list || !list.length) { fails.push('刷新后找不到以前的版本'); return fails; }
        // 先恢复「恢复默认之前」那一份：背景图回来
        await inPage(a, `[...document.querySelectorAll('#snapList li')].find(li => li.textContent.includes('恢复默认之前'))?.querySelector('button').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('.overlay:not([inert]) .gcard button.primary').click(); await new Promise(r => setTimeout(r, 600));`);
        const bg = await inPage(a, `return { bg: bgImage, storedBg: __hbMock.local.bgImage || '' }`);
        if (!bg.bg || !bg.storedBg) fails.push('恢复默认时删掉的背景图没有找回来');
        // 再恢复最早的那一份（打开页面时的版本）：布局回到最开始
        await inPage(a, `renderSide(); await new Promise(r => setTimeout(r, 300)); const li = [...document.querySelectorAll('#snapList li')].filter(li => li.textContent.includes('打开主页时')).pop(); li.querySelector('button').click(); await new Promise(r => setTimeout(r, 300)); document.querySelector('.overlay:not([inert]) .gcard button.primary').click(); await new Promise(r => setTimeout(r, 600));`);
        const after = await inPage(a, `return { root: JSON.stringify(root), bg: bgImage, stored: JSON.stringify(__hbMock.local.layout.root) }`);
        if (after.root !== orig) fails.push('恢复后布局和原来的不一样');
        if (after.stored !== orig) fails.push('恢复后没有保存');
        if (!after.bg) fails.push('恢复布局时把背景图弄丢了');
        await inPage(a, `undo(); await new Promise(r => setTimeout(r, 300));`);
        if (await inPage(a, `return JSON.stringify(root)`) === orig) fails.push('恢复后不能撤销');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'safe-boot-error',
    desc: '启动时出了没预料到的错：不是一片空白，而是显示原因和「用安全模式打开」，并且不写任何存储',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: { ...typical(), failStartup: true }, timeout: 3000 });
      try {
        const fails = [];
        await new Promise(r => setTimeout(r, 500));
        const r = await inPage(a, `return { bar: document.querySelector('#safeBar')?.textContent || '', layout: JSON.stringify(__hbMock.local.layout) }`);
        if (!/模拟的启动错误/.test(r.bar)) fails.push('启动出错时没有显示原因');
        if (!/安全模式/.test(r.bar)) fails.push('启动出错时没有恢复入口');
        if (r.layout !== JSON.stringify(typical().local.layout)) fails.push('启动出错后改动了保存的布局');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'net-error-retry',
    desc: '天气和新闻的服务器返回 500：显示看得懂的说明和「重试」，搜索框照常；网络恢复后点重试能显示内容',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical(), network: 'error' });
      try {
        const fails = [];
        await new Promise(r => setTimeout(r, 1500));
        const st = await inPage(a, `const q = (t) => document.querySelector('.node[data-type=' + t + ']');
          return { wx: q('weather')?.textContent || '', rss: q('rss')?.textContent || '', wxBtn: !!q('weather')?.querySelector('button'), rssBtn: !!q('rss')?.querySelector('button'), search: !!document.querySelector('.node[data-type=search] input') }`);
        for (const [k, t] of [['天气', st.wx], ['新闻', st.rss]]) {
          if (/Unexpected token|JSON|is not valid|HTTP \d|Failed to fetch/.test(t)) fails.push(`${k}显示了原始的英文错误：${t.slice(0, 60)}`);
          if (!/500|服务器/.test(t)) fails.push(`${k}没有说明是服务器出错：${t.slice(0, 60)}`);
        }
        if (!st.wxBtn) fails.push('天气出错后没有「重试」');
        if (!st.rssBtn) fails.push('新闻出错后没有「重试」');
        if (!st.search) fails.push('搜索框不见了');
        a.network = 'online';
        await inPage(a, `document.querySelectorAll('.node[data-type=weather] button, .node[data-type=rss] button').forEach(b => b.click()); await new Promise(r => setTimeout(r, 1500));`);
        const ok = await inPage(a, `return { wx: document.querySelector('.node[data-type=weather]')?.textContent || '', rss: document.querySelectorAll('.node[data-type=rss] .rss-a').length }`);
        if (!/Testville/.test(ok.wx)) fails.push('网络恢复后点重试，天气还是没有显示');
        if (!ok.rss) fails.push('网络恢复后点重试，新闻还是没有显示');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'net-hang',
    desc: '服务器一直不回应：页面照常打开；天气和新闻不会一直「正在获取」，超时后显示说明和「重试」；打字联想不会卡住，网络恢复后能联想',
    async run(b, origin) {
      const { page: a, ready } = await openHomebase(b, origin, { seed: typical(), network: 'hang' });
      try {
        const fails = [];
        if (ready == null) { fails.push('服务器不回应时页面没有打开'); return fails; }
        await new Promise(r => setTimeout(r, 10000));
        const st = await inPage(a, `const q = (t) => document.querySelector('.node[data-type=' + t + ']');
          return { wx: q('weather')?.textContent || '', rss: q('rss')?.textContent || '', wxBtn: !!q('weather')?.querySelector('button'), rssBtn: !!q('rss')?.querySelector('button') }`);
        if (/正在获取/.test(st.wx) || !st.wxBtn) fails.push('10 秒后天气还在「正在获取」，没有超时和重试：' + st.wx.slice(0, 40));
        if (/正在获取/.test(st.rss) || !st.rssBtn) fails.push('10 秒后新闻还在「正在获取」，没有超时和重试：' + st.rss.slice(0, 40));
        // 联想：断网时打的词不会被记成「没有联想」；网络恢复后同一个词能联想
        const typeIt = (w) => inPage(a, `const inp = document.querySelector('.node[data-type=search] input'); inp.focus();
          inp.value = ''; inp.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 100));
          inp.value = '${w}'; inp.dispatchEvent(new Event('input', { bubbles: true }));
          await new Promise(r => setTimeout(r, 1200));
          return document.querySelector('.node[data-type=search]')?.textContent.includes('example 联想')`);
        a.network = 'offline'; await typeIt('exam');
        a.network = 'online'; const prev = a.fakes; a.fakes = (u) => /suggestqueries/.test(u) ? { type: 'application/json', body: JSON.stringify(['exam', ['example 联想']]) } : prev(u);
        const n = await typeIt('exam');
        if (!n) fails.push('网络恢复后打字联想没有出现');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'module-isolation',
    desc: '一个模块渲染时报错、或者一直不结束：其他模块照常显示，页面能继续更新；出错的模块显示说明和「重试」，编辑时能选中、删除',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        const r1 = await inPage(a, `window.__orig = R.quote; R.quote = () => { throw new Error('故意的错误'); };
          render(); await new Promise(r => setTimeout(r, 400));
          const q = document.querySelector('.node[data-type=quote]');
          return { has: !!q, text: q?.textContent || '', btn: !!q?.querySelector('button'), others: document.querySelectorAll('.node[data-type=clock], .node[data-type=search]').length }`);
        if (!r1.has) fails.push('出错的模块没有自己的位置（编辑时选不中、删不掉）');
        if (!/故意的错误/.test(r1.text) || !r1.btn) fails.push('出错的模块没有显示原因和「重试」');
        if (r1.others < 2) fails.push('一个模块出错，其他模块没显示');
        const r2 = await inPage(a, `R.quote = window.__orig; document.querySelector('.node[data-type=quote] button')?.click(); await new Promise(r => setTimeout(r, 400));
          return document.querySelector('.node[data-type=quote]')?.textContent || ''`);
        if (/故意的错误/.test(r2) || !r2) fails.push('点重试后模块没有恢复');
        // 一直不结束的模块
        const r3 = await inPage(a, `R.quote = () => new Promise(() => {});
          const old = document.querySelector('#page').firstChild; render(); await new Promise(r => setTimeout(r, 5000));
          const ok = document.querySelector('#page').firstChild !== old;
          R.quote = window.__orig; render(); await new Promise(r => setTimeout(r, 4000));
          return { ok, later: !!document.querySelector('.node[data-type=quote] .quote, .node[data-type=quote] blockquote') || /[一-龥A-Za-z]{4,}/.test(document.querySelector('.node[data-type=quote]')?.textContent || '') }`);
        if (!r3.ok) fails.push('一个模块一直不结束，页面就不再更新');
        if (!r3.later) fails.push('卡住的模块恢复后，页面还是不更新');
        // 编辑时能选中、删除出错的模块
        const r4 = await inPage(a, `R.quote = () => { throw new Error('x'); }; setEditing(true); await new Promise(r => setTimeout(r, 300));
          const q = document.querySelector('.node[data-type=quote]'); const id = q?.dataset.id;
          if (id) { select(id); remove(id); } await new Promise(r => setTimeout(r, 300)); R.quote = window.__orig; setEditing(false);
          let left = 0; walk(root, n => { if (n.type === 'quote') left++; }); return { id: !!id, left }`);
        if (!r4.id || r4.left) fails.push('编辑时删不掉出错的模块');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'a11y-names',
    desc: '所有能操作的元素都有可读的名称（读屏软件能念出来），图片都有 alt：首页、编辑侧栏的每个标签页、右键菜单',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        await new Promise(r => setTimeout(r, 800));
        const r = await inPage(a, `const out = {};
          out['首页'] = __hbA11y.unnamed().concat(__hbA11y.noAlt());
          setEditing(true); await new Promise(r => setTimeout(r, 300));
          for (const t of ['page', 'block', 'tree', 'colors', 'more']) {
            if (t === 'block') select(findRole('main').kids[0].id);
            tab = t; renderSide(); await new Promise(r => setTimeout(r, 200));
            out['侧栏 ' + t] = __hbA11y.unnamed(document.querySelector('#side')).concat(__hbA11y.noAlt(document.querySelector('#side')));
          }
          // 每种模块的设置
          const types = new Set(); walk(root, n => { if (!types.has(n.type)) { types.add(n.type); select(n.id); tab = 'block'; renderSide(); const u = __hbA11y.unnamed(document.querySelector('#side')); if (u.length) out['设置 ' + n.type] = u; } });
          setEditing(false); await new Promise(r => setTimeout(r, 200));
          const t = document.querySelector('.node[data-type=shortcuts] a.tile');
          t.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); await new Promise(r => setTimeout(r, 200));
          const m = document.querySelector('.ctx'); out['右键菜单'] = m ? __hbA11y.unnamed(m) : ['（没有打开菜单）'];
          if (m && m.getAttribute('role') !== 'menu') out['右键菜单'].push('菜单没有 role=menu');
          return out;`);
        return Object.entries(r).filter(([, v]) => v.length).map(([k, v]) => `${k}：${v.length} 个没有名称，比如 ${v.slice(0, 3).join('、')}`);
      } finally { await a.close(); }
    },
  },
  {
    name: 'a11y-contrast',
    desc: '默认配色下，主题色、浅色、深色三种模式，页面和编辑侧栏的文字对比度都达到 WCAG AA（正文 4.5，大字 3）',
    async run(b, origin) {
      const fails = [];
      for (const mode of ['tint', 'light', 'dark']) {
        const seed = typical(); seed.local.layout.page.mode = mode;
        const { page: a } = await openHomebase(b, origin, { seed });
        try {
          await new Promise(r => setTimeout(r, 800));
          const r = await inPage(a, `const low = __hbA11y.lowContrast();
            setEditing(true); await new Promise(r => setTimeout(r, 300));
            for (const t of ['page', 'block', 'colors', 'more']) { tab = t; renderSide(); await new Promise(r => setTimeout(r, 150)); low.push(...__hbA11y.lowContrast(document.querySelector('#side')).map(x => '侧栏 ' + t + '：' + x)); }
            return [...new Set(low)];`);
          if (r.length) fails.push(`${mode}：${r.length} 处对比度不足，比如 ${r.slice(0, 4).join('；')}`);
        } finally { await a.close(); }
      }
      return fails;
    },
  },
  {
    name: 'a11y-keyboard',
    desc: '键盘：Tab 到的每个元素都有看得见的焦点框；结构树能用键盘选中模块，重画后焦点不丢；Esc、⌘/Ctrl+Z、/ 都能用；中文输入法选词时按回车不会提交',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const key = async (k, mods = 0, code) => { for (const type of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code: code || k, modifiers: mods, windowsVirtualKeyCode: { Tab: 9, Escape: 27, Enter: 13, '/': 191, z: 90, ' ': 32 }[k] || 0 }); };
      try {
        const fails = [];
        await a.front(); await new Promise(r => setTimeout(r, 800));
        await inPage(a, `document.activeElement?.blur(); window.scrollTo(0, 0)`);
        const noRing = [];
        for (let i = 0; i < 40; i++) {
          await key('Tab');
          const r = await inPage(a, `const e = document.activeElement; if (!e || e === document.body) return null; const host = e.closest('form.search') || e; return __hbA11y.focusRing(e) || __hbA11y.focusRing(host) ? '' : __hbA11y.desc(e)`);
          if (r) noRing.push(r);
        }
        if (noRing.length) fails.push(`${noRing.length} 个元素聚焦时没有焦点框：${[...new Set(noRing)].slice(0, 5).join('、')}`);
        // 结构树
        const t = await inPage(a, `setEditing(true); await new Promise(r => setTimeout(r, 300)); selId = null; tab = 'block'; renderSide(); await new Promise(r => setTimeout(r, 200));
          const rows = [...document.querySelectorAll('#side .tr')]; const row = rows[3];
          return { focusable: rows.filter(r => r.tabIndex >= 0).length, total: rows.length, id: row?.dataset.id }`);
        if (t.focusable < t.total) fails.push(`结构树里 ${t.total - t.focusable} 行不能用 Tab 聚焦`);
        await inPage(a, `document.querySelector('#side .tr[data-id="${t.id}"]')?.focus()`);
        await key('Enter');
        await new Promise(r => setTimeout(r, 300));
        const sel = await inPage(a, `return { sel: selId, focus: document.activeElement?.dataset?.id || __hbA11y.desc(document.activeElement) }`);
        if (sel.sel !== t.id) fails.push('在结构树上按回车没有选中模块');
        if (sel.focus !== t.id) fails.push(`选中后焦点丢了（现在在 ${sel.focus}）`);
        // Esc：菜单、编辑
        await inPage(a, `setEditing(false); await new Promise(r => setTimeout(r, 200)); document.querySelector('.node[data-type=shortcuts] a.tile').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 300, clientY: 300 })); await new Promise(r => setTimeout(r, 200));`);
        await key('Escape');
        if (await inPage(a, `return !!document.querySelector('.ctx')`)) fails.push('Esc 没有关闭右键菜单');
        await inPage(a, `setEditing(true); await new Promise(r => setTimeout(r, 200)); document.activeElement?.blur();`);
        await key('Escape');
        if (await inPage(a, `return editing`)) fails.push('Esc 没有退出编辑');
        // ⌘Z、Ctrl+Z
        for (const [name, mods] of [['⌘Z', 4], ['Ctrl+Z', 2]]) {
          const n0 = await inPage(a, `setEditing(true); await new Promise(r => setTimeout(r, 200)); document.activeElement?.blur(); const id = findRole('main').kids[0].id; remove(id); await new Promise(r => setTimeout(r, 400)); return findRole('main').kids.length`);
          await key('z', mods, 'KeyZ'); await new Promise(r => setTimeout(r, 200));
          if (await inPage(a, `return findRole('main').kids.length`) !== n0 + 1) fails.push(`${name} 没有撤销`);
        }
        await inPage(a, `setEditing(false); await new Promise(r => setTimeout(r, 200)); document.activeElement?.blur();`);
        await key('/', 0, 'Slash');
        if (await inPage(a, `return document.activeElement?.closest('.node')?.dataset.type`) !== 'search') fails.push('/ 没有跳到搜索框');
        // 中文输入法：选词时的回车（isComposing）不提交
        const ime = await inPage(a, `const ev = (el) => el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', isComposing: true, keyCode: 229, bubbles: true, cancelable: true }));
          const todo = (() => { let x; walk(root, n => { if (!x && n.type === 'todo') x = n; }); return x; })(); const n0 = todo.items.length;
          const add = document.querySelector('.node[data-type=todo] .todo-add'); add.value = 'zhong'; ev(add); await new Promise(r => setTimeout(r, 300));
          const fin = document.querySelector('.node[data-type=focus] input'); let focusSet = false;
          if (fin) { fin.value = 'zhong'; ev(fin); await new Promise(r => setTimeout(r, 300)); let f; walk(root, n => { if (n.type === 'focus') f = n; }); focusSet = !!(f.focus && f.focus.text === 'zhong'); }
          return { todo: todo.items.length - n0, focusSet }`);
        if (ime.todo) fails.push('输入法选词时按回车，就把拼音加成了待办');
        if (ime.focusSet) fails.push('输入法选词时按回车，就把拼音存成了今日焦点');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'a11y-narrow-platform',
    desc: '窄窗口（375、600 px）不横向溢出，编辑侧栏在窗口里；Windows 上快捷键提示写 Ctrl，Mac 上写 ⌘',
    async run(b, origin) {
      const fails = [];
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        for (const w of [375, 600]) {
          await a.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: false });
          await new Promise(r => setTimeout(r, 400));
          const r = await inPage(a, `const o1 = __hbA11y.overflowX(); setEditing(true); await new Promise(r => setTimeout(r, 300));
            const s = document.querySelector('#side').getBoundingClientRect(); const o2 = __hbA11y.overflowX(); setEditing(false);
            return { o1, o2, inside: s.left >= 0 && s.right <= innerWidth }`);
          if (r.o1 > 0) fails.push(`${w} px 宽时页面横向溢出 ${r.o1} px`);
          if (r.o2 > 0 || !r.inside) fails.push(`${w} px 宽时编辑侧栏超出窗口`);
        }
      } finally { await a.close(); }
      for (const [platform, want, bad] of [['Win32', /Ctrl\+Z/, /⌘/], ['MacIntel', /⌘Z/, /Ctrl\+Z/]]) {
        const { page: p } = await openHomebase(b, origin, { seed: { ...typical(), platform } });
        try {
          const r = await inPage(p, `setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 200));
            return { help: [...document.querySelectorAll('#sideBody p.hint')].map(x => x.textContent).find(t => /撤销/.test(t)) || '', undo: document.querySelector('#undoBtn').title, redo: document.querySelector('#redoBtn').title }`);
          const all = r.help + ' ' + r.undo + ' ' + r.redo;
          if (!want.test(all) || bad.test(all)) fails.push(`${platform} 上快捷键提示不对：${all.slice(0, 120)}`);
        } finally { await p.close(); }
      }
      return fails;
    },
  },
  {
    name: 'tabs-write-during-boot',
    desc: '页面启动到一半时，别的标签页保存了更新的布局（比如关掉的标签页最后几个字）：启动完成后显示更新的那一份，之后保存也不会把它覆盖',
    async run(b, origin) {
      const seed = typical();
      const newer = JSON.parse(JSON.stringify(seed.local.layout));
      newer.savedAt = seed.local.layout.savedAt + 60000;
      (function w(n) { if (n.type === 'note') { n.text = '别的标签页刚写的'; return true; } return (n.kids || []).some(w); })(newer.root);
      const { page: a } = await openHomebase(b, origin, { seed: { ...seed, writeDuringBoot: newer } });
      try {
        await new Promise(r => setTimeout(r, 400));
        const fails = [];
        const r = await inPage(a, `return { text: H.note().text, at: savedAt }`);
        if (r.text !== '别的标签页刚写的') fails.push(`启动期间别处写入的更新被忽略了，显示的是「${r.text}」`);
        // 再在这里改别的东西并保存：那几个字不能被覆盖
        await inPage(a, `page.radius = 9; save(); flushSave(); await new Promise(r => setTimeout(r, 300));`);
        const stored = await inPage(a, `return H.stored()`);
        const conf = await inPage(a, `return H.conflicts()`);
        if (!stored.includes('别的标签页刚写的') && !conf.includes('别的标签页刚写的')) fails.push('之后一保存，别处写的字就被覆盖了，也没有留副本');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-apply-undo',
    desc: '换主题（HB-008）：只改配色、字体、圆角和背景；模块、便签、模块自己的颜色、自定义 CSS 和其他设置不变；存一份「换主题之前」；撤销一次就完全换回来',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        const before = await inPage(a, `
          H.type('换主题前的便签'); H.note().colors = { '--fg': '#123456' };
          page.css = '.mine { color: red }'; page.title = '我的标题'; page.linkTarget = 'same'; page.colors = { '--card': '#fafafa' };
          flushSave(); await new Promise(r => setTimeout(r, 300));
          return { all: JSON.stringify({ page, root }), other: H.nonTheme(), stored: H.stored() };`);
        const r = await inPage(a, `
          const btn = await H.themeBtn('night'); if (!btn) return { err: '编辑 › 页面 里没有「夜间」主题按钮' };
          btn.click(); await new Promise(r => setTimeout(r, 600));
          const st = __hbMock.local;
          return {
            mode: page.mode, font: page.font, colors: page.colors, dataMode: document.documentElement.dataset.mode,
            other: H.nonTheme(), storedMode: st.layout?.page?.mode,
            snap: (st.layoutSnapshots || []).filter(s => s.reason === 'theme').map(s => JSON.stringify({ page: s.layout.page, root: s.layout.root })),
            pressed: (await H.themes()).filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.querySelector('.tc-n').textContent),
            toast: H.toast(),
          };`);
        if (r.err) return [r.err];
        if (r.mode !== 'dark' || r.dataMode !== 'dark') fails.push(`换成「夜间」后配色模式是 ${r.mode} / ${r.dataMode}`);
        if (JSON.stringify(r.colors) !== '{}') fails.push('整页的部件颜色没有换成主题的（应清空）');
        if (r.other !== before.other) fails.push('换主题改动了模块树或非主题设置（标题、链接方式、自定义 CSS 等）');
        if (r.storedMode !== 'dark') fails.push('换主题后没有保存');
        if (!r.snap.includes(before.all)) fails.push('没有存「换主题之前」的版本');
        if (r.pressed.join() !== '夜间') fails.push(`按下状态的主题按钮是「${r.pressed.join()}」，应只有「夜间」`);
        if (!r.toast.includes('夜间')) fails.push(`没有提示换成了哪个主题（提示：${r.toast}）`);
        const u = await inPage(a, `document.querySelector('.toast button')?.click(); await new Promise(r => setTimeout(r, 400));
          return { all: JSON.stringify({ page, root }), stored: H.stored(), dataMode: document.documentElement.dataset.mode };`);
        if (u.all !== before.all) fails.push('点提示里的「撤销」后没有完全换回来');
        const sp = JSON.parse(u.stored);
        if (JSON.stringify({ page: sp.page, root: sp.root }) !== before.all) fails.push('撤销后存储里不是换主题前的样子');
        if (u.dataMode !== 'light') fails.push(`撤销后页面配色模式是 ${u.dataMode}`);
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-module-colors',
    desc: '换主题时模块自己的颜色默认保留；勾选「同时清除模块自己的颜色」才清，清除和换主题是一次改动，撤销一次全部回来',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        const r = await inPage(a, `
          H.note().colors = { '--fg': '#123456' }; flushSave(); await new Promise(r => setTimeout(r, 200));
          const before = JSON.stringify({ page, root });
          (await H.themeBtn('paper')).click(); await new Promise(r => setTimeout(r, 400));
          const kept = JSON.stringify(H.note().colors);
          const tg = [...document.querySelectorAll('#side .f')].find(x => x.textContent.includes(i18n('同时清除模块自己的颜色')));
          const input = tg?.querySelector('input, button, [role=switch]');
          if (!input) return { err: '有模块颜色时没有「同时清除模块自己的颜色」选项' };
          input.click(); await new Promise(r => setTimeout(r, 400));
          (await H.themeBtn('night')).click(); await new Promise(r => setTimeout(r, 400));
          const cleared = JSON.stringify(H.note().colors), mode = page.mode;
          undo(); await new Promise(r => setTimeout(r, 300));
          const back = JSON.stringify(H.note().colors), mode2 = page.mode;
          undo(); await new Promise(r => setTimeout(r, 300));
          return { kept, cleared, mode, back, mode2, all: JSON.stringify({ page, root }) === before, opt: themeOpt.clearMods };`);
        if (r.err) return [r.err];
        if (r.kept !== '{"--fg":"#123456"}') fails.push(`默认换主题把模块自己的颜色改了：${r.kept}`);
        if (r.cleared !== '{}' || r.mode !== 'dark') fails.push(`勾选后换主题，模块颜色是 ${r.cleared}、模式是 ${r.mode}`);
        if (r.back !== '{"--fg":"#123456"}' || r.mode2 !== 'tint') fails.push(`撤销一次没有同时恢复模块颜色和主题（${r.back}，${r.mode2}）`);
        if (!r.all) fails.push('再撤销一次没有回到最初');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-background-image',
    desc: '用着自己的背景图片时换主题：默认保留图片；取消「保留我的背景图片」才换成主题背景，图片文件不删，撤销后图片回来',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        const r = await inPage(a, `
          bgImage = '${PNG}'; page.bgType = 'image'; page.dim = 20; await chrome.storage.local.set({ bgImage }); flushSave(); applyPage();
          (await H.themeBtn('glass')).click(); await new Promise(r => setTimeout(r, 400));
          const keep = { bgType: page.bgType, dim: page.dim, glass: page.glass };
          const tg = [...document.querySelectorAll('#side .f')].find(x => x.textContent.includes(i18n('保留我的背景图片')));
          const input = tg?.querySelector('input, button, [role=switch]');
          if (!input) return { err: '用着背景图片时没有「保留我的背景图片」选项' };
          input.click(); await new Promise(r => setTimeout(r, 400));
          (await H.themeBtn('night')).click(); await new Promise(r => setTimeout(r, 400));
          const replaced = page.bgType, stillThere = !!(await chrome.storage.local.get('bgImage')).bgImage;
          undo(); await new Promise(r => setTimeout(r, 300));
          return { keep, replaced, stillThere, back: page.bgType, bg: document.querySelector('#bg').style.background.includes('url(') };`);
        if (r.err) return [r.err];
        if (r.keep.bgType !== 'image' || r.keep.dim !== 20 || r.keep.glass !== true) fails.push(`默认换主题没有保留背景图片：${JSON.stringify(r.keep)}`);
        if (r.replaced !== 'theme') fails.push(`取消保留后背景是 ${r.replaced}，应换成主题背景`);
        if (!r.stillThere) fails.push('换主题把背景图片文件删了');
        if (r.back !== 'image' || !r.bg) fails.push('撤销后背景图片没有回来');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-contrast',
    desc: '每个内置主题：页面和编辑侧栏的文字对比度达到 WCAG AA；窄窗口（400 px）没有横向滚动；英文界面下主题名有翻译',
    async run(b, origin) {
      const fails = [];
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const ids = await inPage(a, `return HBTheme.BUILTIN.map(t => t.id)`);
        for (const id of ids) {
          const r = await inPage(a, `
            HBTheme.BUILTIN.find(t => t.id === '${id}') && applyTheme(HBTheme.BUILTIN.find(t => t.id === '${id}'));
            setEditing(false); await new Promise(r => setTimeout(r, 500));
            const low = __hbA11y.lowContrast();
            setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 200));
            low.push(...__hbA11y.lowContrast(document.querySelector('#side')).map(x => '侧栏：' + x));
            setEditing(false); return [...new Set(low)];`);
          if (r.length) fails.push(`${id}：${r.length} 处对比度不足，比如 ${r.slice(0, 3).join('；')}`);
        }
        await a.send('Emulation.setDeviceMetricsOverride', { width: 400, height: 800, deviceScaleFactor: 1, mobile: false });
        const narrow = await inPage(a, `const out = [];
          for (const t of HBTheme.BUILTIN) { applyTheme(t); await new Promise(r => setTimeout(r, 300)); if (__hbA11y.overflowX() > 1) out.push(t.id); }
          return out;`);
        if (narrow.length) fails.push(`窄窗口下有横向滚动：${narrow.join('、')}`);
        const en = await inPage(a, `return [...HBTheme.BUILTIN, ...RECIPES].flatMap(t => [t.name, t.desc]).filter(n => !window.HB_EN?.[n])`);
        if (en.length) fails.push(`主题或主页配方的名字、说明没有英文：${en.join('、')}`);
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'theme-library',
    desc: '主题库（HB-016）：把当前外观存成我的主题（不改布局）；点卡片换上、撤销一次换回；导出的文件合格且不带保存时间；删除可撤销；刷新、别的标签页、完整备份和撤销导入都带着我的主题',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      try {
        const s = await inPage(a, `
          await H.themes(); (await H.themeBtn('night')).click(); await new Promise(r => setTimeout(r, 400));
          page.accent = '#b0462a'; page.font = 'serif'; flushSave(); await H.themes();
          const stored0 = H.stored(), undo0 = undoStack.length;
          H.sideBtn('存为我的主题…').click(); await new Promise(r => setTimeout(r, 100));
          const inp = document.querySelector('#side .tname input');
          if (!inp) return { err: '点「存为我的主题…」后没有名字输入框' };
          const focused = document.activeElement === inp;
          inp.value = '晚霞'; inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await new Promise(r => setTimeout(r, 300));
          const cards = H.mine();
          const r = { focused, n: myThemes.length, name: myThemes[0]?.name, id: myThemes[0]?.id, storedN: (__hbMock.local.myThemes || []).length,
            cards: cards.map(c => c.querySelector('.tc-n').textContent), pressed: cards.map(c => c.getAttribute('aria-pressed')),
            layoutSame: H.stored() === stored0, undoSame: undoStack.length === undo0, toast: H.toast() };
          H.sideBtn('存为我的主题…').click(); await new Promise(r => setTimeout(r, 100));
          document.querySelector('#side .tname input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await new Promise(r => setTimeout(r, 200));
          r.dupN = myThemes.length; r.dupToast = H.toast();
          (await H.themeBtn('night')).click(); await new Promise(r => setTimeout(r, 300));
          await H.themes();
          H.sideBtn('存为我的主题…').click(); await new Promise(r => setTimeout(r, 100));
          document.querySelector('#side .tname input').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
          await new Promise(r => setTimeout(r, 200));
          r.builtinN = myThemes.length; r.builtinToast = H.toast();
          return r;`);
        if (s.err) return [s.err];
        if (!s.focused) fails.push('名字输入框打开后没有得到焦点');
        if (s.n !== 1 || s.name !== '晚霞' || s.storedN !== 1) fails.push(`存为我的主题后：内存 ${s.n} 个（${s.name}），存储 ${s.storedN} 个，应各 1 个「晚霞」`);
        if (s.cards.join() !== '晚霞' || s.pressed.join() !== 'true') fails.push(`「我的主题」卡片：${s.cards.join()}，按下状态 ${s.pressed.join()}`);
        if (!s.layoutSame || !s.undoSame) fails.push('存为我的主题改动了布局或撤销记录（应只存主题库）');
        if (!/晚霞/.test(s.toast)) fails.push(`存好后没有提示（${s.toast}）`);
        if (s.dupN !== 1 || !/已经在我的主题里/.test(s.dupToast)) fails.push(`同样的外观又存了一份（${s.dupN} 个，提示：${s.dupToast}）`);
        if (s.builtinN !== 1 || !/内置主题/.test(s.builtinToast)) fails.push(`内置主题的外观也存成了我的主题（${s.builtinN} 个，提示：${s.builtinToast}）`);

        const u = await inPage(a, `
          (await H.themeBtn('paper')).click(); await new Promise(r => setTimeout(r, 300));
          await H.themes();
          const before = JSON.stringify({ page, root }), mineT = myThemes[0];
          H.mine()[0].click(); await new Promise(r => setTimeout(r, 400));
          const r = { matches: HBTheme.matches(page, mineT, DEFAULT_PAGE), accent: page.accent, storedAccent: __hbMock.local.layout.page.accent,
            snap: (__hbMock.local.layoutSnapshots || []).some(x => x.reason === 'theme' && JSON.stringify({ page: x.layout.page, root: x.layout.root }) === before),
            toast: H.toast() };
          undo(); await new Promise(r => setTimeout(r, 300));
          r.back = JSON.stringify({ page, root }) === before;
          return r;`);
        if (!u.matches || u.accent !== '#b0462a' || u.storedAccent !== '#b0462a') fails.push(`点「晚霞」卡片后外观不对（强调色 ${u.accent}，存储 ${u.storedAccent}）`);
        if (!u.snap) fails.push('换成我的主题前没有存「换主题之前」的版本');
        if (!/晚霞/.test(u.toast)) fails.push(`换成我的主题后提示里没有名字（${u.toast}）`);
        if (!u.back) fails.push('换成我的主题后撤销一次没有完全换回');

        const e = await inPage(a, `
          await H.themes();
          const one = await H.grab(() => document.querySelector('#side .tcards.mine .tc-acts .mini:not(.danger)').click());
          (H.mine()[0]).click(); await new Promise(r => setTimeout(r, 300)); await H.themes();
          const cur = await H.grab(() => H.sideBtn('导出当前外观').click());
          const v1 = one && HBTheme.validate(one, themeCtx()), v2 = cur && HBTheme.validate(cur, themeCtx());
          return { one, cur, ok1: v1?.ok && !v1.errors.length, ok2: v2?.ok && !v2.errors.length, sameLook: !!cur && HBTheme.matches(page, cur, DEFAULT_PAGE) };`);
        if (!e.one || !e.ok1) fails.push('导出我的主题：没有文件或文件不合格');
        else { if ('at' in e.one) fails.push('导出的主题文件里带着保存时间 at'); if (e.one.tokens.accent !== '#b0462a' || e.one.name !== '晚霞') fails.push('导出的主题文件内容不对'); }
        if (!e.cur || !e.ok2 || !e.sameLook) fails.push('「导出当前外观」：没有文件、文件不合格或和当前外观不一样');
        else if (e.cur.name !== '晚霞') fails.push(`当前外观就是「晚霞」时，导出的名字是「${e.cur.name}」`);

        const d = await inPage(a, `
          const id = myThemes[0].id, look = H.look();
          document.querySelector('#side .tcards.mine .tc-acts .mini.danger').click(); await new Promise(r => setTimeout(r, 200));
          const r = { n: myThemes.length, storedN: __hbMock.local.myThemes.length, lookSame: H.look() === look, toast: H.toast() };
          document.querySelector('.toast button')?.click(); await new Promise(r => setTimeout(r, 200));
          r.back = myThemes.length === 1 && myThemes[0].id === id && __hbMock.local.myThemes.length === 1;
          return r;`);
        if (d.n !== 0 || d.storedN !== 0) fails.push('删除我的主题后还在');
        if (!d.lookSame) fails.push('删除我的主题改动了当前外观');
        if (!d.back) fails.push(`删除后点「撤销」没有恢复（提示：${d.toast}）`);

        await openHomebase(b, origin, { page: a });
        const re = await inPage(a, `await H.themes(); return { n: myThemes.length, cards: H.mine().map(c => c.querySelector('.tc-n').textContent) }`);
        if (re.n !== 1 || re.cards.join() !== '晚霞') fails.push(`刷新后我的主题是 ${re.n} 个（${re.cards.join()}）`);

        const { page: c } = await openHomebase(b, origin, { context: a.ctx });
        try {
          await inPage(a, `page.accent = '#123456'; flushSave(); await H.themes(); H.sideBtn('存为我的主题…').click(); await new Promise(r => setTimeout(r, 100));
            const i = document.querySelector('#side .tname input'); i.value = '深海'; i.dispatchEvent(new Event('input', { bubbles: true }));
            i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 400));`);
          const other = await inPage(c, `return myThemes.map(t => t.name).join()`);
          if (other !== '深海,晚霞') fails.push(`另一个标签页里的我的主题没跟着更新：${other}`);
        } finally { await c.close(); }

        const bk = await inPage(a, `
          const file = JSON.parse(await H.exportNow());
          const r = { inFile: (file.myThemes || []).map(t => t.name).join() };
          const old = { ...file }; delete old.myThemes;
          await H.importText(JSON.stringify(old)); r.afterOld = myThemes.map(t => t.name).join();
          await H.importText(JSON.stringify({ ...file, myThemes: [file.myThemes[1], { kind: 'theme', v: 1, tokens: { css: 'x' } }] }));
          r.afterNew = myThemes.map(t => t.name).join(); r.storedNew = (__hbMock.local.myThemes || []).map(t => t.name).join(); r.toast = H.toast();
          await undoImport(); await new Promise(r => setTimeout(r, 300));
          r.afterUndo = myThemes.map(t => t.name).join();
          return r;`);
        if (bk.inFile !== '深海,晚霞') fails.push(`完整备份里的我的主题：${bk.inFile}`);
        if (bk.afterOld !== '深海,晚霞') fails.push(`导入没有我的主题的旧备份后，我的主题变成了：${bk.afterOld}`);
        if (bk.afterNew !== '晚霞' || bk.storedNew !== '晚霞') fails.push(`导入备份后我的主题是 ${bk.afterNew}（存储 ${bk.storedNew}），应是备份里合格的那 1 个`);
        if (!/1 处/.test(bk.toast)) fails.push(`备份里坏掉的主题没有计入提示（${bk.toast}）`);
        if (bk.afterUndo !== '深海,晚霞') fails.push(`撤销导入后我的主题是 ${bk.afterUndo}`);

        const low = await inPage(a, `await H.themes(); return __hbA11y.lowContrast(document.querySelector('#side'))`);
        if (low.length) fails.push(`有我的主题时侧栏 ${low.length} 处对比度不足：${low.slice(0, 3).join('；')}`);
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-import-preview',
    desc: '导入主题文件（HB-016）：先整页预览，不改配置、不保存；取消、Esc、改布局、退出编辑都回到原样；应用和点主题一样能撤销，并存进我的主题（不重复存）；不兼容的字段列出来；备份、模块、更新版本和坏文件给出明白的说明且什么都不改',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      const FILE = JSON.stringify({ kind: 'theme', v: 1, id: 'sea', name: '海盐', tokens: { mode: 'dark', accent: '#2fa8b5', font: 'serif', radius: 99, colors: { '--fg': 'url(x)' }, css: 'body{}' } });
      try {
        const p = await inPage(a, `
          await H.themes(); flushSave();
          const before = JSON.stringify({ page, root }), stored = H.stored(), boot = localStorage.getItem('boot'), shown0 = H.shown();
          await H.importTheme(${JSON.stringify(FILE)});
          const bar = document.querySelector('#themePv');
          const r = { bar: !!bar, shown0, shown: H.shown(), same: JSON.stringify({ page, root }) === before, storedSame: H.stored() === stored, bootSame: localStorage.getItem('boot') === boot,
            name: bar?.querySelector('.tpv-t')?.textContent || '', warn: bar?.querySelector('.tpv-w summary')?.textContent || '', items: bar?.querySelectorAll('.tpv-w li').length || 0,
            focus: document.activeElement?.textContent || '', applyText: i18n('应用') };
          if (bar) { bar.querySelector('details').open = true; r.low = __hbA11y.lowContrast(bar); }
          await new Promise(r => setTimeout(r, 400)); r.storedLater = H.stored() === stored;
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 100));
          r.escBar = !!document.querySelector('#themePv'); r.escShown = H.shown(); r.escEditing = editing; r.escToast = H.toast();
          await H.importTheme(${JSON.stringify(FILE)}); document.querySelector('#themePv .tpv-b button:not(.primary)').click(); await new Promise(r => setTimeout(r, 100));
          r.cancelBar = !!document.querySelector('#themePv'); r.cancelShown = H.shown();
          await H.importTheme(${JSON.stringify(FILE)}); H.type('预览时打的字'); await new Promise(r => setTimeout(r, 100));
          r.editBar = !!document.querySelector('#themePv'); r.editShown = H.shown(); r.editMode = page.mode;
          await H.themes(); flushSave();
          await H.importTheme(${JSON.stringify(FILE)}); setEditing(false); await new Promise(r => setTimeout(r, 100));
          r.leaveBar = !!document.querySelector('#themePv'); r.leaveShown = H.shown();
          r.myN = myThemes.length; r.stillStored = JSON.parse(H.stored()).page.mode;
          return r;`);
        if (!p.bar) return ['导入主题文件后没有预览条'];
        if (JSON.parse(p.shown).mode !== 'dark' || !/serif|Georgia|Songti/i.test(JSON.parse(p.shown).font)) fails.push(`预览时页面没有换成导入的主题：${p.shown}`);
        if (!p.same || !p.storedSame || !p.storedLater) fails.push('预览改动了配置或存储（应只换看到的样子）');
        if (!p.bootSame) fails.push('预览写进了下次打开用的 boot 缓存');
        if (!p.name.includes('海盐')) fails.push(`预览条上没有主题名（${p.name}）`);
        if (!/2/.test(p.warn) || p.items !== 2) fails.push(`不兼容的字段：提示「${p.warn}」，列出 ${p.items} 项，应是 2 项（危险颜色、不认识的 css）`);
        if (p.low?.length) fails.push(`预览条对比度不足：${p.low.slice(0, 3).join('；')}`);
        if (p.focus !== p.applyText) fails.push(`预览条出现后焦点不在「应用」上（在「${p.focus}」）`);
        if (p.escBar || p.escShown !== p.shown0 || !p.escEditing || !/取消预览/.test(p.escToast)) fails.push(`按 Esc：预览条 ${p.escBar}，外观 ${p.escShown}，编辑模式 ${p.escEditing}（Esc 应只取消预览，不退出编辑）`);
        if (p.cancelBar || p.cancelShown !== p.shown0) fails.push('点「取消」后没有回到原样');
        if (p.editBar || p.editShown !== p.shown0 || p.editMode === 'dark') fails.push('预览时改了布局：预览没有结束，或者主题被存进了配置');
        if (p.leaveBar || p.leaveShown !== p.shown0) fails.push('预览时退出编辑：预览没有结束');
        if (p.myN !== 0 || p.stillStored === 'dark') fails.push('没点「应用」，主题却被存进了我的主题或配置');

        const ap = await inPage(a, `
          await H.themes(); flushSave(); await new Promise(r => setTimeout(r, 300));
          const before = JSON.stringify({ page, root });
          await H.importTheme(${JSON.stringify(FILE)});
          document.querySelector('#themePv .primary').click(); await new Promise(r => setTimeout(r, 400));
          const r = { bar: !!document.querySelector('#themePv'), mode: page.mode, radius: page.radius, fg: page.colors['--fg'] || '', storedMode: JSON.parse(H.stored()).page.mode,
            mine: myThemes.map(t => t.name).join(), id: myThemes[0]?.id || '', toast: H.toast(),
            snap: (__hbMock.local.layoutSnapshots || []).some(x => x.reason === 'theme' && JSON.stringify({ page: x.layout.page, root: x.layout.root }) === before) };
          undo(); await new Promise(r => setTimeout(r, 300));
          r.back = JSON.stringify({ page, root }) === before; r.mineAfterUndo = myThemes.length;
          await H.importTheme(${JSON.stringify(FILE)}); document.querySelector('#themePv .primary').click(); await new Promise(r => setTimeout(r, 300));
          r.dupN = myThemes.length; r.dupToast = H.toast();
          await H.importTheme(JSON.stringify(HBTheme.BUILTIN.find(t => t.id === 'paper'))); document.querySelector('#themePv .primary').click(); await new Promise(r => setTimeout(r, 300));
          r.builtinN = myThemes.length; r.builtinToast = H.toast();
          return r;`);
        if (ap.bar) fails.push('点「应用」后预览条还在');
        if (ap.mode !== 'dark' || ap.storedMode !== 'dark' || ap.radius !== 28 || ap.fg) fails.push(`应用后：模式 ${ap.mode}（存储 ${ap.storedMode}），圆角 ${ap.radius}（应夹到 28），危险颜色 ${ap.fg}`);
        if (ap.mine !== '海盐' || ap.id === 'sea') fails.push(`应用后我的主题是「${ap.mine}」，id ${ap.id}（应存一个「海盐」，用新的 u- id）`);
        if (!ap.snap) fails.push('应用导入的主题前没有存「换主题之前」');
        if (!/海盐/.test(ap.toast)) fails.push(`应用后没有提示（${ap.toast}）`);
        if (!ap.back) fails.push('应用导入的主题后撤销一次没有完全换回');
        if (ap.mineAfterUndo !== 1) fails.push('撤销换主题把我的主题也删了（主题库不跟着撤销）');
        if (ap.dupN !== 1 || !/没有重复存/.test(ap.dupToast)) fails.push(`同一个主题导入两次存了两份（${ap.dupN} 个；${ap.dupToast}）`);
        if (ap.builtinN !== 1 || !/没有重复存/.test(ap.builtinToast)) fails.push(`导入和内置主题一样的文件也存进了我的主题（${ap.builtinN} 个；${ap.builtinToast}）`);

        const backup = await inPage(a, `return await H.exportNow()`);
        const BAD = [
          ['坏 JSON', '{"kind":', '不是有效的 JSON'],
          ['完整备份', backup, '完整备份'],
          ['单个模块', JSON.stringify({ app: 'Homebase', kind: 'module', v: 4, node: { type: 'note' } }), '单个模块'],
          ['更新版本', JSON.stringify({ kind: 'theme', v: 2, tokens: { mode: 'dark' } }), '更新版本'],
          ['没有能用的字段', JSON.stringify({ kind: 'theme', v: 1, tokens: { css: 'body{}', colors: 'x' } }), '不认识的字段'],
          ['别的文件', JSON.stringify({ hello: 1 }), '不是 Homebase 的主题文件'],
        ];
        for (const [label, text, want] of BAD) {
          const r = await inPage(a, `
            await H.themes(); flushSave(); const before = JSON.stringify({ page, root }), stored = H.stored(), n = myThemes.length;
            await H.importTheme(${JSON.stringify(text)});
            return { bar: !!document.querySelector('#themePv'), same: JSON.stringify({ page, root }) === before && H.stored() === stored && myThemes.length === n,
              msg: document.querySelector('#sideBody .hint.err')?.textContent || '', role: document.querySelector('#sideBody .hint.err')?.getAttribute('role') };`);
          if (r.bar) fails.push(`${label}：出现了预览条`);
          if (!r.same) fails.push(`${label}：改动了配置或我的主题`);
          if (!r.msg.includes(want)) fails.push(`${label}：说明是「${r.msg}」，应包含「${want}」`);
          else if (r.role !== 'alert') fails.push(`${label}：错误说明读屏软件读不到（没有 role=alert）`);
        }

        const en = await inPage(a, `
          const errs = [...HBTheme.validate({ kind: 'theme', v: 1, tokens: { zz: 1, mode: 'x', tint: 'red', font: 'nope', radius: 'a', glass: 1, colors: { '--zz': '#fff', '--fg': 'url(x)' } } }, themeCtx()).errors,
            ...HBTheme.validate({ kind: 'theme', v: 1, tokens: { colors: 'x' } }).errors, ...['不是主题文件', '不是主题文件（kind 不是 theme）', '主题里没有 tokens', '主题是空的'],
            ...HBTheme.validate({ kind: 'theme', v: 9 }).errors];
          const key = (m) => { for (const [re, tpl] of THEME_ERR) if (re.test(m)) return tpl; return m; };
          return errs.map(key).filter(k => !window.HB_EN?.[k]);`);
        if (en.length) fails.push('校验说明没有英文：' + en.join('、'));
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'theme-preview-matches',
    desc: '主题预览图和套用后的页面一致（HB-009）：配色模式、毛玻璃、背景，以及文字、次要文字、卡片、边框、底色、图标底色、强调色、圆角、字体都相同',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const r = await inPage(a, `
          const VARS = ['--fg', '--muted', '--card', '--line', '--base', '--tile', '--accent', '--radius', '--font'];
          const look = (e) => { const cs = getComputedStyle(e); return Object.fromEntries(VARS.map(v => [v, cs.getPropertyValue(v).trim()])); };
          const out = [];
          for (const t of HBTheme.BUILTIN) {
            await H.themes();
            const card = (await H.themes()).find(b => b.querySelector('.tc-n').textContent === i18n(t.name));
            const tp = card?.querySelector('.tp');
            if (!tp) { out.push(t.id + '：没有预览图'); continue; }
            const want = { mode: tp.dataset.mode, glass: tp.classList.contains('glass'), bg: getComputedStyle(tp).backgroundImage !== 'none' ? getComputedStyle(tp).backgroundImage : getComputedStyle(tp).backgroundColor, vars: look(tp) };
            card.click(); await new Promise(r => setTimeout(r, 400));
            document.getAnimations().forEach(x => x.finish()); // #bg 有 0.35 秒的颜色过渡，机器忙时 400 ms 还没走完，会读到中间色
            const html = document.documentElement, bg = getComputedStyle(document.querySelector('#bg'));
            const got = { mode: html.dataset.mode, glass: html.classList.contains('glass'), bg: bg.backgroundImage !== 'none' ? bg.backgroundImage : bg.backgroundColor, vars: look(html) };
            for (const k of ['mode', 'glass', 'bg']) if (want[k] !== got[k]) out.push(t.id + '：' + k + ' 预览 ' + want[k] + '，实际 ' + got[k]);
            for (const v of VARS) if (want.vars[v] !== got.vars[v]) out.push(t.id + '：' + v + ' 预览 ' + (want.vars[v] || '（空）') + '，实际 ' + (got.vars[v] || '（空）'));
          }
          return out;`);
        return r;
      } finally { await a.close(); }
    },
  },
  {
    name: 'recipe-apply-undo',
    desc: '主页配方（HB-009）：套用后主题和「主体」里的模块都换成配方的，顶栏不变；预览图画的模块和套用后一样多；存「套用主页配方之前」；一次撤销全部回来；套用后对比度达到 AA',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const fails = [];
        const ids = await inPage(a, `return RECIPES.map(r => r.id)`);
        if (ids.join() !== 'research,dev,work,minimal') fails.push(`官方主页配方应该是研究、开发、工作、极简：${ids}`);
        for (const id of ids) {
          const r = await inPage(a, `
            const rc = RECIPES.find(x => x.id === '${id}');
            // 先改一点：套用前的样子和已有的版本不同，才看得出套用前有没有另存一份
            (H.note() || {}).text = '配方前 ${id}'; flushSave(); await new Promise(r => setTimeout(r, 200));
            const before = JSON.stringify({ page, root }), top = JSON.stringify(findRole('header') || null);
            await H.themes();
            const card = [...document.querySelectorAll('#side .tcards.recipes button')].find(b => b.querySelector('.tc-n').textContent === i18n(rc.name));
            if (!card) return { err: '没有「' + rc.name + '」的卡片' };
            const thumbCount = card.querySelectorAll('.tp-m').length;
            card.click(); await new Promise(r => setTimeout(r, 300));
            // HB-037 起先弹出预览，按「套用」才换
            const go = [...(document.querySelector('.overlay:not([inert]) .gcard')?.querySelectorAll('.row button') || [])].find(b => b.textContent === i18n('套用'));
            if (!go) return { err: '点「' + rc.name + '」后没有预览对话框' };
            go.click(); await new Promise(r => setTimeout(r, 500));
            const main = findRole('main'), want = recipeKids(rc).map(n => n.type);
            const res = {
              theme: HBTheme.matches(page, HBTheme.BUILTIN.find(t => t.id === rc.theme), DEFAULT_PAGE),
              types: JSON.stringify(main.kids.map(n => n.type)) === JSON.stringify(want), thumbCount, count: main.kids.length,
              top: JSON.stringify(findRole('header') || null) === top,
              snap: (__hbMock.local.layoutSnapshots || []).some(s => s.reason === 'recipe' && JSON.stringify({ page: s.layout.page, root: s.layout.root }) === before),
              stored: (__hbMock.local.layout?.page?.mode) === page.mode,
              toast: H.toast(),
            };
            setEditing(false); await new Promise(r => setTimeout(r, 400));
            res.low = __hbA11y.lowContrast();
            undo(); await new Promise(r => setTimeout(r, 400));
            res.back = JSON.stringify({ page, root }) === before;
            const sp = JSON.parse(H.stored()); res.backStored = JSON.stringify({ page: sp.page, root: sp.root }) === before;
            return res;`);
          if (r.err) { fails.push(r.err); continue; }
          if (!r.theme) fails.push(`${id}：套用后不是配方的主题`);
          if (!r.types) fails.push(`${id}：「主体」里的模块不是配方的布局`);
          if (r.thumbCount !== r.count) fails.push(`${id}：预览图画了 ${r.thumbCount} 个模块，套用后有 ${r.count} 个`);
          if (!r.top) fails.push(`${id}：顶栏被改了`);
          if (!r.snap) fails.push(`${id}：没有存「套用主页配方之前」的版本`);
          if (!r.stored) fails.push(`${id}：套用后没有保存`);
          if (!r.toast) fails.push(`${id}：没有提示`);
          if (r.low.length) fails.push(`${id}：套用后 ${r.low.length} 处对比度不足，比如 ${r.low.slice(0, 2).join('；')}`);
          if (!r.back || !r.backStored) fails.push(`${id}：撤销一次没有完全回到套用前（内存 ${r.back}，存储 ${r.backStored}）`);
        }
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'data-card',
    desc: '只读数据卡（HB-046）：没允许时只显示说明和「允许读取」、不发请求、别的模块照常；允许后读到 JSON 用卡片显示、更新时间；请求不带 Cookie 和来源网址、有大小上限；在刷新间隔内重开页面不再请求；到了刷新时间自动重读；服务器出错、内容太大、不是 JSON 时只这张卡片报错，有旧数据时先显示旧的并说明；文字格式按行；拒绝权限不影响主页；隐私模式停掉；导入时列出要读的网站；对比度和名称；没有报错',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      const base = a.fakes; let F = {};
      const fake = (u) => { for (const [k, v] of Object.entries(F)) if (u.startsWith(k)) return typeof v === 'function' ? v() : v; return base(u); };
      a.fakes = fake;
      const JSONR = (o) => ({ type: 'application/json', body: JSON.stringify(o) });
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        const card = (id) => `document.querySelector('#page .node[data-id="${id}"] .dcard')`;
        const txt = (id) => J(`return ${card(id)}?.textContent || ''`);
        const hits = (host) => a.external.filter(u => u.includes(host)).length;
        const URL1 = 'https://api.example.com/repo.json';
        F[URL1] = JSONR({ name: 'homebase', description: 'A new tab page', items: [{ t: 'one', u: 'https://example.com/1' }, { t: 'two', u: 'https://example.com/2' }] });
        await J(`window.__inits = []; const of = window.fetch; window.fetch = (u, o) => { window.__inits.push([String(u), o && { credentials: o.credentials, referrerPolicy: o.referrerPolicy }]); return of(u, o); }; return 1`);
        // A. 没允许：只显示说明和按钮，不发请求，别的模块照常
        await J(`const d = mk('data', { url: '${URL1}' }); d.id = 'DC1'; root.kids.splice(2, 0, d); save(); await render(); return 1`);
        await wait(500);
        const t0 = await txt('DC1');
        want(/允许 Homebase 访问这个网站/.test(t0) && t0.includes('https://api.example.com') && hits('api.example.com') === 0, '没允许时只显示说明、不发请求：' + JSON.stringify([t0, hits('api.example.com')]));
        want(await J(`return !!document.querySelector('#page .node[data-type=clock] .clock') && !!document.querySelector('#page .search input')`), '没允许时别的模块照常');
        // B. 拒绝：还是说明，主页不受影响
        await J(`const o = chrome.permissions.request; chrome.permissions.request = () => Promise.resolve(false); ${card('DC1')}.querySelector('button').click(); await new Promise(r => setTimeout(r, 500)); chrome.permissions.request = o; return 1`);
        want(/允许 Homebase 访问/.test(await txt('DC1')) && hits('api.example.com') === 0 && !(await J(`return (window.__hbErrors || []).length`)), '拒绝后还是说明、不发请求、没有报错');
        // C. 允许后读到 JSON
        await J(`${card('DC1')}.querySelector('button').click(); return 1`);
        await wait(1200);
        const t1 = await txt('DC1');
        want(/homebase/.test(t1) && /A new tab page/.test(t1) && /更新于 刚刚/.test(t1) && hits('api.example.com') === 1, '允许后读到 JSON 用卡片显示：' + JSON.stringify([t1, hits('api.example.com')]));
        const init = await J(`return window.__inits.find(x => x[0].includes('api.example.com'))?.[1]`);
        want(init && init.credentials === 'omit' && init.referrerPolicy === 'no-referrer', '请求不带 Cookie 和来源网址：' + JSON.stringify(init));
        // D. 刷新间隔内重开页面：不再请求，直接显示
        await J(`flushSave(); return 1`);
        await openHomebase(b, origin, { page: a }); a.fakes = fake; // 重开页面会换回默认的假网络
        await wait(800);
        want(/A new tab page/.test(await txt('DC1')) && hits('api.example.com') === 1, '刷新间隔内重开页面不再请求：' + hits('api.example.com'));
        // E. 自己写的显示方式：列表和链接
        await J(`const n = locate('DC1').n; n.spec = JSON.stringify({ view: { col: [{ text: '{{ src.name | upper }}', weight: 'bold' }, { list: 'src.items', item: { link: '{{ it.u }}', label: '{{ i + 1 }}. {{ it.t }}' } }] } }); save(); await render(); return 1`);
        await wait(500);
        const e1 = await J(`const c = ${card('DC1')}; return { t: c.textContent, a: [...c.querySelectorAll('a')].map(x => x.getAttribute('href')) }`);
        want(/HOMEBASE/.test(e1.t) && JSON.stringify(e1.a) === '["https://example.com/1","https://example.com/2"]', '自己写的显示方式：' + JSON.stringify(e1));
        const fw = await J(`return +getComputedStyle(${card('DC1')}.querySelector('.wg-text.w-bold')).fontWeight`);
        want(fw >= 600, '卡片的样式（粗细、大小、颜色）在数据卡里也起作用：' + fw);
        // F. 到了刷新时间自动重读（服务器出错时先显示旧的并说明）
        F[URL1] = { status: 500, body: 'oops' };
        await J(`const k = HBData.key('${URL1}', 'json'); dataStore[k].at -= 31 * 60e3; ${card('DC1')}.__drec = dataStore[k]; return 1`);
        await wait(2500);
        const st = await txt('DC1');
        want(/HOMEBASE/.test(st) && /没有更新（服务器出错（500））/.test(st) && hits('api.example.com') === 2, '到了刷新时间重读，出错时先显示旧的并说明：' + JSON.stringify([st, hits('api.example.com')]));
        F[URL1] = JSONR({ name: 'renamed', items: [] });
        await J(`${card('DC1')}.querySelector('.stale-note button').click(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(/RENAMED/.test(await txt('DC1')) && !/没有更新/.test(await txt('DC1')), '点「重试」读到新的');
        // G. 没有旧数据时出错：只这张卡片报错
        const bad = [['https://api.example.com/big.json', { type: 'application/json', body: '"' + 'x'.repeat(300 * 1024) + '"' }, /内容太大（超过 256 KB）/],
          ['https://api.example.com/html.json', { type: 'text/html', body: '<html>nope</html>' }, /服务器返回的内容看不懂/],
          ['https://api.example.com/404.json', { status: 404, body: '' }, /服务器出错（404）/]];
        for (const [u, f, re] of bad) {
          F[u] = f;
          await J(`const n = locate('DC1').n; n.url = '${u}'; save(); await render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
          const t = await txt('DC1');
          want(re.test(t) && /数据读取失败/.test(t) && !!(await J(`return !!document.querySelector('#page .node[data-type=clock] .clock')`)), '出错只这张卡片报错：' + u + ' ' + t);
        }
        want(!(await J(`return JSON.stringify(dataStore).includes('xxxxxxxxxx')`)), '太大的内容没有存进缓存');
        // H. 文字格式按行
        const URL2 = 'https://api.example.com/notes.txt';
        F[URL2] = { body: 'first line\nsecond line\nthird' };
        await J(`const n = locate('DC1').n; n.url = '${URL2}'; n.as = 'text'; n.spec = JSON.stringify({ view: { list: 'src.lines', max: 2, item: { text: '- {{ it }}' } } }); save(); await render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        const tx = await txt('DC1');
        want(/- first line/.test(tx) && /- second line/.test(tx) && !/third/.test(tx), '文字格式按行：' + tx);
        // I. 地址不对
        await J(`const n = locate('DC1').n; n.url = 'javascript:alert(1)'; save(); await render(); return 1`);
        want(/只能是 http/.test(await txt('DC1')), '地址不对时说明');
        // J. 隐私模式停掉：不显示、不请求
        await J(`const n = locate('DC1').n; n.url = '${URL1}'; n.as = 'json'; n.spec = '{"view": {"text": "{{ src.name }}"}}'; delete dataStore[HBData.key('${URL1}', 'json')]; privacy = HBPrivacy.clean({ on: true }); privApply(); await new Promise(r => setTimeout(r, 800)); return 1`);
        const before = hits('api.example.com');
        want(!(await J(`return !!${card('DC1')}`)) && hits('api.example.com') === before, '隐私模式下数据卡停掉、不请求');
        await J(`privacy = HBPrivacy.clean({ on: false }); privApply(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(/RENAMED|renamed/i.test(await txt('DC1')), '退出隐私模式后照常');
        // K. 导入时列出要读的网站
        const notes = await J(`return tplNotes(HBTpl.inspect({ app: 'Homebase', kind: 'component', tpl: 1, v: 1, node: { type: 'data', url: 'https://data.example.org/a.json' } }, tplCtx()))`);
        want(Array.isArray(notes) && notes.some(t => t.includes('data.example.org') && /数据卡/.test(t)), '导入时列出数据卡要读的网站：' + JSON.stringify(notes));
        // L. 对比度和名称
        for (const mode of ['light', 'dark']) {
          await J(`page.mode = '${mode}'; applyPage(); await new Promise(r => setTimeout(r, 500)); return 1`);
          const q = await J(`const w = document.querySelector('#page .node[data-id=DC1]'); return { low: __hbA11y.lowContrast(w), un: __hbA11y.unnamed(w) }`);
          want(!q.low.length && !q.un.length, mode + ' 对比度和名称：' + JSON.stringify(q));
        }
        await J(`page.mode = 'light'; applyPage(); return 1`);
        want(!(await J(`return window.__hbErrors || []`)).length, '不该有报错：' + JSON.stringify(await J(`return window.__hbErrors || []`)));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'bg-motion',
    desc: '动态背景（HB-048）：默认关着时没有图层、不跑动画；流光、极光是 CSS 动画；微粒是画布、最多每秒 30 帧；标签页在后台时停下；减少动态效果时只画一张静止的；关掉后图层和循环都没了；设置保存、写错的值变回关；设置面板里能选',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        const info = () => J(`const e = document.getElementById('bgfx'); return { has: !!e, kind: e?.className || '', state: e?.dataset.state || '', raf: !!bgfx.raf, frames: bgfx.frames,
          anims: e ? e.getAnimations({ subtree: true }).map(x => x.playState) : [], canvas: !!e?.querySelector('canvas'), inBg: e?.parentElement?.id || '' }`);
        const setFx = (k) => J(`page.bgFx = '${k}'; save(); applyPage(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const hide = (on) => J(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${on} }); document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 300)); return 1`);
        // A. 默认关
        await J(`window.__raf = 0; const o = window.requestAnimationFrame; window.requestAnimationFrame = (f) => { window.__raf++; return o(f); }; return 1`);
        await wait(1000);
        const i0 = await info();
        want(!i0.has && !i0.raf && (await J(`return page.bgFx`)) === 'none', '默认关：没有图层：' + JSON.stringify(i0));
        // B. 流光：CSS 动画在跑，图层在 #bg 里、在压暗那层下面
        await setFx('drift');
        const i1 = await info();
        want(i1.has && i1.kind === 'fx-drift' && i1.state === 'run' && i1.inBg === 'bg' && i1.anims.length >= 2 && i1.anims.every(x => x === 'running') && !i1.raf, '流光：' + JSON.stringify(i1));
        const pe = await J(`return getComputedStyle(document.getElementById('bgfx')).pointerEvents`);
        want(pe === 'none' && await J(`return document.elementFromPoint(innerWidth / 2, innerHeight - 5)?.closest('#bgfx') === null`), '图层不挡点击');
        // C. 后台：停下；回来：继续
        await hide(true);
        const i2 = await info();
        want(i2.state === 'paused' && i2.anims.every(x => x === 'paused'), '后台时流光停下：' + JSON.stringify(i2));
        await hide(false);
        want((await info()).anims.every(x => x === 'running'), '回来后继续');
        // D. 极光
        await setFx('aurora');
        const i3 = await info();
        want(i3.kind === 'fx-aurora' && i3.anims.length === 3 && await J(`return document.querySelectorAll('#bgfx').length`) === 1, '极光（换了以后只有一个图层）：' + JSON.stringify(i3));
        // E. 微粒：画布，最多每秒 30 帧
        await setFx('particles');
        const f0 = (await info()).frames; await wait(1000); const i4 = await info();
        const fps = i4.frames - f0;
        want(i4.canvas && i4.raf && fps >= 5 && fps <= 33, '微粒在动、每秒不超过 30 帧：' + JSON.stringify([fps, i4]));
        const cv = await J(`const c = document.querySelector('#bgfx canvas'); return { w: c.width, h: c.height, iw: innerWidth, dpr: devicePixelRatio }`);
        want(cv.w <= Math.round(cv.iw * Math.min(1.5, cv.dpr)) + 1 && cv.w > 0, '画布最多 1.5 倍像素：' + JSON.stringify(cv));
        const moved = await J(`const a = JSON.stringify(bgfx.dots.slice(0, 3)); await new Promise(r => setTimeout(r, 300)); return a !== JSON.stringify(bgfx.dots.slice(0, 3))`);
        want(moved, '微粒的位置在变');
        // F. 后台：画布循环停下
        await hide(true);
        const g0 = (await info()).frames; await wait(800); const i5 = await info();
        want(!i5.raf && i5.frames === g0 && i5.state === 'paused', '后台时微粒不画：' + JSON.stringify([g0, i5]));
        await hide(false);
        await wait(500);
        want((await info()).raf && (await info()).frames > g0, '回来后继续画');
        // G. 减少动态效果：静止
        await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
        await wait(400);
        const h0 = await info(); await wait(700); const i6 = await info();
        want(i6.state === 'static' && !i6.raf && i6.frames === h0.frames && i6.frames > 0, '减少动态：微粒只画一张：' + JSON.stringify([h0, i6]));
        await setFx('drift');
        const i7 = await info();
        want(i7.state === 'static' && i7.anims.length === 0 && i7.has, '减少动态：流光没有动画、还显示：' + JSON.stringify(i7));
        await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
        await wait(400);
        want((await info()).anims.every(x => x === 'running') && (await info()).anims.length >= 2, '关掉减少动态后又动起来');
        // H. 设置保存，重开页面还在
        await J(`flushSave(); return 1`);
        await openHomebase(b, origin, { page: a });
        await wait(600);
        want((await info()).kind === 'fx-drift', '重开页面后还是流光');
        // I. 关掉：图层和循环都没了
        await setFx('particles'); await setFx('none');
        const i8 = await info();
        want(!i8.has && !i8.raf, '关掉后没有图层和循环：' + JSON.stringify(i8));
        // J. 写错的值变回关
        await J(`const L = __hbMock.local.layout; L.page.bgFx = 'fireworks'; L.savedAt = Date.now(); await chrome.storage.local.set({ layout: L }); return 1`);
        await openHomebase(b, origin, { page: a });
        await wait(500);
        want((await J(`return page.bgFx`)) === 'none' && !(await info()).has, '写错的值变回关：' + await J(`return page.bgFx`));
        // K. 设置面板
        await J(`setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const sel = await J(`const s = [...document.querySelectorAll('#sideBody select')].find(x => [...x.options].some(o => o.value === 'aurora')); if (!s) return null;
          s.value = 'aurora'; s.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 300)); return [page.bgFx, document.getElementById('bgfx')?.className]`);
        want(JSON.stringify(sel) === '["aurora","fx-aurora"]', '设置面板里能选：' + JSON.stringify(sel));
        await J(`undo(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want((await J(`return page.bgFx`)) === 'none' && !(await info()).has, '能撤销');
        want(!(await J(`return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'bg-media',
    desc: '内置 Shader 和我的视频（HB-049）：丝绸、星云用 WebGL、一半分辨率、每秒不超过 30 帧、有画出东西；后台停、减少动态和电量低时静止；没有 WebGL 或显卡上下文丢了换成流光，换走时不会误换；视频存进 IndexedDB、静音循环播放、后台暂停、减少动态停在第一帧、重开页面还在、隐私模式不显示；格式不对、太大不存；坏文件放不了时提示、背景照常；删除后存储里没有；备份里没有视频；另一台电脑上没有视频时什么都不显示',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        const info = () => J(`const e = document.getElementById('bgfx'); const v = e?.querySelector('video');
          return { has: !!e, kind: bgfx.kind, cls: e?.className || '', state: e?.dataset.state || '', fallback: e?.dataset.fallback || '', video: e?.dataset.video || '', raf: !!bgfx.raf, frames: bgfx.frames, gl: !!bgfx.gl,
            anims: e ? e.getAnimations({ subtree: true }).map(x => x.playState) : [], n: document.querySelectorAll('#bgfx').length,
            v: v ? { src: v.src.slice(0, 5), paused: v.paused, t: v.currentTime, muted: v.muted, loop: v.loop, hidden: v.hidden } : null }`);
        const setFx = (k) => J(`page.bgFx = '${k}'; save(); applyPage(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const hide = (on) => J(`Object.defineProperty(document, 'hidden', { configurable: true, get: () => ${on} }); document.dispatchEvent(new Event('visibilitychange')); await new Promise(r => setTimeout(r, 400)); return 1`);
        const reduce = async (on) => { await a.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: on ? 'reduce' : 'no-preference' }] }); await wait(400); };
        const toasts = () => J(`return [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`);
        // 0. 关着时不问电量，开了才问一次
        const bat = await J(`window.__batN = 0; const o = navigator.getBattery?.bind(navigator); navigator.getBattery = () => { __batN++; return o ? o() : Promise.reject(); };
          bgfx.batAsked = false; applyPage(); applyPage(); const off = __batN; page.bgFx = 'drift'; applyPage(); applyPage(); const on = __batN; page.bgFx = 'none'; applyPage(); return [off, on]`);
        want(JSON.stringify(bat) === '[0,1]', '关着时不问电量，开了才问一次：' + JSON.stringify(bat));
        // A. 丝绸、星云
        for (const k of ['silk', 'nebula']) {
          await setFx(k);
          const f0 = (await info()).frames; await wait(1000); const i = await info();
          const fps = i.frames - f0;
          want(i.gl && i.cls === 'fx-' + k && i.state === 'run' && i.raf && fps >= 5 && fps <= 33 && i.n === 1, k + '：WebGL 在画、每秒不超过 30 帧：' + JSON.stringify([fps, i]));
          const px = await J(`bgfxDraw(); const gl = bgfx.gl, c = bgfx.cv, buf = new Uint8Array(c.width * c.height * 4); gl.readPixels(0, 0, c.width, c.height, gl.RGBA, gl.UNSIGNED_BYTE, buf);
            let on = 0, max = 0; for (let i = 3; i < buf.length; i += 4) { if (buf[i]) on++; if (buf[i] > max) max = buf[i]; }
            return { w: c.width, h: c.height, iw: innerWidth, ih: innerHeight, on: on / (buf.length / 4), max, err: gl.getError() }`);
          want(px.w === Math.min(Math.round(px.iw / 2), 960) && px.on > 0.05 && px.max < 140 && px.err === 0, k + '：一半分辨率、画出了很淡的颜色：' + JSON.stringify(px));
        }
        // B. 后台、减少动态、电量低
        await hide(true);
        const g0 = (await info()).frames; await wait(600); const i1 = await info();
        want(i1.state === 'paused' && !i1.raf && i1.frames === g0, 'Shader 后台时停下：' + JSON.stringify(i1));
        await hide(false);
        await reduce(true);
        const h0 = await info(); await wait(600); const i2 = await info();
        want(i2.state === 'static' && !i2.raf && i2.frames === h0.frames && i2.gl, 'Shader 减少动态时静止：' + JSON.stringify(i2));
        await reduce(false);
        await J(`window.__bt = new EventTarget(); __bt.charging = false; __bt.level = 0.1; bgfxBattery(__bt); await new Promise(r => setTimeout(r, 300)); return 1`);
        const i3 = await info();
        want(i3.state === 'static' && !i3.raf, '电量低又没充电：静止：' + JSON.stringify(i3));
        await J(`__bt.charging = true; __bt.dispatchEvent(new Event('chargingchange')); await new Promise(r => setTimeout(r, 300)); return 1`);
        want((await info()).state === 'run' && (await info()).raf, '插上电后又动起来');
        // C. 没有 WebGL：换成流光
        await J(`window.__gc = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return t === 'webgl' ? null : __gc.call(this, t, o); }; bgfxClear(); applyPage(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const i4 = await info();
        want(i4.fallback === 'drift' && i4.cls === 'fx-drift' && !i4.gl && i4.anims.length >= 2 && i4.anims.every(x => x === 'running'), '没有 WebGL 时换成流光：' + JSON.stringify(i4));
        await J(`HTMLCanvasElement.prototype.getContext = __gc; bgfxClear(); applyPage(); await new Promise(r => setTimeout(r, 300)); return 1`);
        // D. 显卡上下文丢了：换成流光；自己换走时不会误换
        await J(`bgfx.gl.getExtension('WEBGL_lose_context').loseContext(); await new Promise(r => setTimeout(r, 500)); return 1`);
        const i5 = await info();
        want(i5.fallback === 'drift' && i5.cls === 'fx-drift' && i5.n === 1, '显卡上下文丢了换成流光：' + JSON.stringify(i5));
        await setFx('silk'); await J(`bgfxClear(); applyPage(); window.__oldGl = bgfx.gl; return 1`); await setFx('aurora'); await wait(500);
        const i6 = await info();
        want(i6.cls === 'fx-aurora' && !i6.fallback && i6.n === 1, '从 Shader 换走后不会误换成流光：' + JSON.stringify(i6));
        want(await J(`return __oldGl.isContextLost()`), '换走时放掉了显卡上下文');
        // E. 视频：录一段 WebM，存进来
        const saved = await J(`const c = document.createElement('canvas'); c.width = 64; c.height = 36; const x = c.getContext('2d'); let n = 0;
          const iv = setInterval(() => { x.fillStyle = 'hsl(' + (n++ * 30 % 360) + ',60%,50%)'; x.fillRect(0, 0, 64, 36); }, 50);
          const rec = new MediaRecorder(c.captureStream(20), { mimeType: 'video/webm;codecs=vp8' }); const parts = []; rec.ondataavailable = (e) => parts.push(e.data);
          const done = new Promise(r => rec.onstop = r); rec.start(); await new Promise(r => setTimeout(r, 1500)); rec.stop(); await done; clearInterval(iv);
          window.__vid = new File(parts, 'loop.webm', { type: 'video/webm' });
          return [await bgVideoSave(__vid), __vid.size, page.bgFx]`);
        want(saved[0] === true && saved[1] > 500 && saved[2] === 'video', '视频存进来了：' + JSON.stringify(saved));
        await wait(1500);
        const v1 = await info();
        want(v1.video === 'ok' && v1.v && v1.v.src === 'blob:' && !v1.v.paused && v1.v.muted && v1.v.loop && v1.v.t > 0, '视频静音循环在放：' + JSON.stringify(v1));
        want(/背景视频已换成「loop.webm」/.test(await toasts()), '有提示');
        const rec = await J(`const r = await mediaGet('bgVideo'); return r && { name: r.name, type: r.type, size: r.size, blob: r.blob instanceof Blob }`);
        want(rec && rec.name === 'loop.webm' && rec.blob && rec.size === saved[1], 'IndexedDB 里有：' + JSON.stringify(rec));
        await J(`setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const pan = await J(`const b = document.querySelector('#sideBody .bgvid'); return b ? b.textContent + ' ' + b.nextElementSibling?.textContent : ''`);
        want(/更换视频/.test(pan) && /删除视频/.test(pan) && /loop\.webm/.test(pan), '编辑面板显示视频和删除按钮：' + pan);
        await J(`setEditing(false); return 1`);
        // F. 后台暂停、减少动态停在第一帧
        await hide(true);
        want((await info()).v.paused, '后台时视频暂停');
        await hide(false); await wait(500);
        want(!(await info()).v.paused, '回来继续放');
        await reduce(true); await wait(300);
        const v2 = await info();
        want(v2.v.paused && v2.v.t === 0 && v2.state === 'static', '减少动态：停在第一帧：' + JSON.stringify(v2.v));
        await reduce(false);
        // G. 重开页面还在
        await J(`flushSave(); return 1`);
        await openHomebase(b, origin, { page: a }); await wait(1500);
        const v3 = await info();
        want(v3.video === 'ok' && v3.v && !v3.v.paused, '重开页面视频还在放：' + JSON.stringify(v3));
        // H. 隐私模式不显示视频
        await J(`setPrivacy(true, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(!(await info()).has, '隐私模式不显示视频');
        await J(`setPrivacy(false, true); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want((await info()).video === 'ok', '退出隐私模式后又有');
        // I. 备份里没有视频
        const bk = await J(`return JSON.stringify(HBBackup.buildBackup({ page, root, bgImage, avatarImage, myTpl, myThemes, spaces: HBSpaces.forBackup(spaces), shelf }, {}))`);
        want(!/loop\.webm|blob:|bgVideo/.test(bk) && /"bgFx":"video"/.test(bk), '备份里只有设置，没有视频');
        // J. 格式不对、太大：不存，原来的还在
        const bad = await J(`const r1 = await bgVideoSave(new File(['x'], 'a.mov', { type: 'video/quicktime' })); const t1 = [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|');
          const r2 = await bgVideoSave(new File([new ArrayBuffer(HBBgfx.MAX_VIDEO + 1)], 'big.mp4', { type: 'video/mp4' })); const t2 = [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|');
          return [r1, /只能用 MP4 或 WebM/.test(t1), r2, /视频太大了：最大 100 MB/.test(t2), (await mediaGet('bgVideo'))?.name]`);
        want(JSON.stringify(bad) === '[false,true,false,true,"loop.webm"]', '格式不对、太大不存：' + JSON.stringify(bad));
        // K. 坏文件：提示，背景照常
        await J(`await bgVideoSave(new File([new Uint8Array(4096).fill(7)], 'broken.webm', { type: 'video/webm' })); await new Promise(r => setTimeout(r, 1500)); return 1`);
        const v4 = await info();
        const t4 = await toasts(), clock = await J(`return !!document.querySelector('#page .node[data-type=clock] .clock')`);
        want(v4.video === 'error' && v4.v.hidden && /背景视频放不了/.test(t4) && clock, '坏文件：提示、不显示视频、页面照常：' + JSON.stringify([v4.video, t4, clock]));
        // L. 删除
        await J(`window.__oldUrl = bgfx.vurl; window.__revoked = []; const o = URL.revokeObjectURL; URL.revokeObjectURL = (u) => { __revoked.push(u); return o.call(URL, u); }; await bgVideoRemove(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return !!__oldUrl && __revoked.includes(__oldUrl)`), '删除时放掉了视频的网址（不占内存）');
        const gone = await J(`return [await mediaGet('bgVideo'), page.bgFx, !!document.getElementById('bgfx'), bgVideoInfo]`);
        want(JSON.stringify(gone) === '[null,"none",false,null]', '删除后存储里没有、设置变回关：' + JSON.stringify(gone));
        // M. 设置是「我的视频」但这台电脑上没有视频（比如同步过来的）
        await setFx('video'); await wait(500);
        const v5 = await info();
        want(v5.video === 'none' && v5.v && !v5.v.src.length, '没有视频时什么都不显示：' + JSON.stringify(v5));
        await setFx('none');
        want(!(await J(`return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'ai-layout',
    desc: '用 AI 写布局（HB-051）：提示词只有用户的要求和模块说明（不带现在的内容、不列要权限或要写规则的模块、不让写网址）；粘回来的回答在代码块里也能认；读不懂时说清楚、对话框不关；预览前什么都不改；预览列出改动、会换掉的内容和去掉了什么；导入后顶栏和自定义 CSS 不动、模块用默认值补齐；能撤销；没有网络请求',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        await J(`page.css = '.x{color:red}'; save(); flushSave(); window.__copied = ''; navigator.clipboard.writeText = async (t) => { window.__copied = t; };
          window.__net = 0; const f = window.fetch; window.fetch = (...x) => { __net++; return f(...x); }; return 1`);
        const before = await J(`return JSON.stringify({ page, root })`);
        // 提示词
        await J(`aiDlg(); await new Promise(r => setTimeout(r, 200)); const t = document.querySelector('.ai-dlg textarea'); t.value = '学习用的首页，大时钟、待办'; t.dispatchEvent(new Event('input'));
          [...document.querySelectorAll('.ai-dlg button')].find(x => x.textContent === '复制提示词').click(); await new Promise(r => setTimeout(r, 200)); return 1`);
        const pr = await J(`return window.__copied`);
        want(/学习用的首页，大时钟、待办/.test(pr) && /"homebase": "plan"/.test(pr) && /- clock  \(时钟/.test(pr) && /- reading  \(阅读台/.test(pr) && /- timer  \(专注计时/.test(pr), '提示词有要求、格式和模块：' + pr.slice(0, 200));
        want(!/- (widget|data|tabs|box|link|avatar|apps|bmbar) /.test(pr) && !/feeds:/.test(pr), '不列要权限、要写规则的模块和网址字段');
        want(!/写周报|Testville|\.x\{color|feeds\.example|mail\.google|myaccount|"role"|"id":/.test(pr), '提示词不带现在的内容（布局、顶栏、地址）');
        want(/fill: "solid" \| "accent" \| "gradient" \| "glass"/.test(pr) && /bgType: "theme" \| "color" \| "gradient"(?! \| "image")/.test(pr) && !/"video"/.test(pr), '同名字段合并、图片和视频不给 AI 选');
        // 读不懂的回答
        const errOf = (txt) => J(`const t = document.querySelectorAll('.ai-dlg textarea')[1]; t.value = ${JSON.stringify(txt)}; t.dispatchEvent(new Event('input'));
          [...document.querySelectorAll('#grpTitle ~ * button, .gcard button')].find(x => x.textContent === '预览').click(); await new Promise(r => setTimeout(r, 200));
          return [document.querySelector('#grpTitle')?.textContent, document.querySelector('.ai-err')?.textContent]`);
        let e = await errOf('');
        want(e[0] === '用 AI 写布局' && /先把 AI 的回答粘进来/.test(e[1]), '空的：' + JSON.stringify(e));
        e = await errOf('抱歉，我不能帮你');
        want(/找不到 JSON/.test(e[1]), '没有 JSON：' + JSON.stringify(e));
        e = await errOf('{"homebase":"backup","modules":[]}');
        want(/不是布局计划/.test(e[1]), '不是计划：' + JSON.stringify(e));
        e = await errOf('{"modules":[{"type":"script"}]}');
        want(/没有能用的模块/.test(e[1]), '没有能用的模块：' + JSON.stringify(e));
        want((await J(`return JSON.stringify({ page, root })`)) === before, '读不懂时什么都不改');
        // 正常的回答
        const plan = { homebase: 'plan', v: 1, name: '学习', look: { mode: 'dark', accent: '#3a6df0', css: 'body{display:none}' },
          modules: [{ type: 'clock', span: 12, face: 'analog', size: 999, onload: 'x', fill: 'rainbow' }, { type: 'todo', span: 6, title: '今天' }, { type: 'countdown', span: 6, title: '考试', date: '2027-06-07' },
            { type: 'script', src: 'https://evil.example/x.js' }, { type: 'rss', feeds: 'https://evil.example/feed' }] };
        e = await errOf('好的！\n```json\n' + JSON.stringify(plan, null, 2) + '\n```\n祝学习顺利');
        const pv = await J(`return [document.querySelector('#grpTitle')?.textContent, [...document.querySelectorAll('.imp-changes li')].map(x => (x.className ? '!' : '') + x.textContent), [...document.querySelectorAll('.tpl-notes:not(.imp-changes) li')].map(x => x.textContent)]`);
        want(pv[0] === '用 AI 写布局', '预览：' + JSON.stringify(pv));
        want(pv[1].some(x => /这个空间的模块：\d+ 个 → \d+ 个/.test(x)) && pv[1].some(x => /^!.*自己写的内容/.test(x)) && pv[1].some(x => /外观会变/.test(x)), '预览列出改动和会换掉的内容：' + JSON.stringify(pv[1]));
        want(pv[2].some(x => /去掉了不认识的模块：script/.test(x)) && pv[2].some(x => /去掉了 \d+ 处/.test(x)) && pv[2].some(x => /超出范围/.test(x)), '预览说明去掉了什么：' + JSON.stringify(pv[2]));
        want((await J(`return JSON.stringify({ page, root })`)) === before, '预览时什么都不改');
        await J(`[...document.querySelectorAll('.gcard button')].find(x => x.textContent === '导入').click(); await new Promise(r => setTimeout(r, 800)); return 1`);
        const af = await J(`const m = findRole('main'); return { kids: m.kids.map(k => [k.type, k.lay.span, k.face || k.title || '', k.type === 'countdown' ? k.date : k.type === 'clock' ? k.size : '', typeof k.id]), bm: !!findRole('header') && JSON.stringify(findRole('header')).includes('bmbar'), mode: page.mode, accent: page.accent, css: page.css, feeds: m.kids.find(k => k.type === 'rss')?.feeds, onload: JSON.stringify(root).includes('onload'), fill: m.kids[0].fill }`);
        want(JSON.stringify(af.kids) === '[["clock",12,"analog",200,"string"],["todo",6,"今天","","string"],["countdown",6,"考试","2027-06-07","string"],["rss",6,"新闻","","string"]]', '导入后的模块：' + JSON.stringify(af.kids));
        want(af.bm && af.mode === 'dark' && af.accent === '#3a6df0' && af.css === '.x{color:red}' && !af.onload && af.fill !== 'rainbow' && !String(af.feeds || '').includes('evil'), '顶栏、自定义 CSS 不动，外观按计划，网址不收：' + JSON.stringify(af));
        want(await J(`return !!document.querySelector('#page .node[data-type=clock] .clock, #page .node[data-type=clock] svg') && !!document.querySelector('#page .node[data-type=countdown]')`), '新模块显示出来了');
        // 撤销
        await J(`await undoImport(); await new Promise(r => setTimeout(r, 800)); return 1`);
        want(await J(`return JSON.stringify(root).includes('写周报') && page.mode !== 'dark'`), '撤销导入后回到原来的样子');
        want(await J(`return palCommands().some(c => c.id === 'ai-layout' && c.run === aiDlg)`), '命令面板里有「用 AI 写布局…」');
        want(await J(`setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 200)); const ok = [...document.querySelectorAll('#sideBody button')].some(x => x.textContent === '用 AI 写布局…'); setEditing(false); return ok`), '「更多 › 备份与迁移」里有入口');
        want((await J(`return window.__net`)) === 0, '没有网络请求');
        want(!(await J(`return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'desk-modules',
    desc: '阅读台、项目卡、专注计时（HB-050）：阅读台一次一篇、备注能改、读完了记时间能撤销、下一篇、粘贴网址加入、本周读完；项目卡名字 / 下一步 / 步骤 / 链接都在卡片上改、进度、截止日期、完成状态、撤销、分享时去掉；专注计时按时间戳算、暂停继续、到时间计一次、重开页面接着走、两个标签页同步、标题提示默认关、没有弹窗',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      let c = null;
      try {
        const J = async (js, p = a) => JSON.parse(await p.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms, p = a) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`, p);
        const q = (id, sel) => `document.querySelector('#page .node[data-id="${id}"] ${sel}')`;
        const txt = (id, p = a) => J(`return ${q(id, '')}?.textContent || ''`, p);
        const typeIn = (sel, v) => J(`const e = ${sel}; e.focus(); e.textContent = ${JSON.stringify(v)}; e.blur(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const enter = (sel, v) => J(`const e = ${sel}; e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        const trap = () => J(`window.__pops = 0; for (const k of ['alert', 'confirm', 'prompt']) window[k] = () => { __pops++; };
          window.Notification = class { constructor() { __pops++; } static requestPermission() { __pops++; return Promise.resolve('denied'); } }; return 1`);
        await trap();
        // ---------- 阅读台 ----------
        await J(`let sh = HBShelf.empty(); for (const [u, t, at] of [['https://a.example.com/1', 'Article One', 1000], ['https://b.example.com/2', 'Second', 3000], ['https://c.example.com/3', 'Pinned Read', 2000]]) sh = HBShelf.addLater(sh, { url: u, title: t, now: at }).shelf || HBShelf.addLater(sh, { url: u, title: t, now: at });
          sh = HBShelf.updateLater(sh, sh.later.find(x => x.title === 'Pinned Read').id, { pinned: true }); await chrome.storage.local.set({ shelf: sh }); shelf = sh;
          const d = mk('reading', {}); d.id = 'RD1'; root.kids.splice(2, 0, d); save(); await render(); return 1`);
        await wait(400);
        const r0 = await J(`const a = ${q('RD1', '.rd-title')}; return [a?.textContent, a?.getAttribute('href'), ${q('RD1', '.rd-foot')}?.textContent]`);
        want(r0[0] === 'Pinned Read' && r0[1] === 'https://c.example.com/3' && /还有 3 篇没读/.test(r0[2]), '阅读台先显示固定的：' + JSON.stringify(r0));
        await typeIn(q('RD1', '.rd-note'), '看第三节');
        want((await J(`return shelf.later.find(x => x.title === 'Pinned Read').note`)) === '看第三节', '备注能改、存进稍后读');
        await J(`${q('RD1', '.rd-acts .b:not(.primary)')}.click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want((await J(`return ${q('RD1', '.rd-title')}.textContent`)) === 'Second', '下一篇');
        await J(`[...document.querySelectorAll('.toast')].forEach(t => t.remove()); ${q('RD1', '.rd-acts .primary')}.click(); await new Promise(r => setTimeout(r, 500)); return 1`);
        const r1 = await J(`const x = shelf.later.find(y => y.title === 'Second'); return [x.done, typeof x.doneAt, ${q('RD1', '.rd-foot')}.textContent, [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')]`);
        want(r1[0] === true && r1[1] === 'number' && /还有 2 篇没读 · 本周读完 1 篇/.test(r1[2]) && /标为已读/.test(r1[3]), '读完了：记时间、计数、有撤销：' + JSON.stringify(r1));
        await J(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click(); await new Promise(r => setTimeout(r, 500)); return 1`);
        want(await J(`const x = shelf.later.find(y => y.title === 'Second'); return !x.done && !('doneAt' in x)`), '撤销后变回没读');
        await enter(q('RD1', '.rd-add'), 'ftp://x.com/a');
        want(await J(`return shelf.later.length === 3 && /只能加入 http/.test([...document.querySelectorAll('.toast')].map(t => t.textContent).join('|'))`), '只收 http(s)');
        await enter(q('RD1', '.rd-add'), 'https://d.example.com/new');
        want(await J(`return shelf.later.length === 4 && document.activeElement === ${q('RD1', '.rd-add')}`), '粘贴网址加入，输入框还在焦点上');
        await J(`let sh = HBShelf.clean((await chrome.storage.local.get('shelf')).shelf).shelf; const r = HBShelf.addLater(sh, { url: 'https://e.example.com/other-tab', title: 'From Other Tab', now: Date.now() + 5000 }); sh = r.shelf || r;
          sh = HBShelf.updateLater(sh, sh.later.find(x => x.title === 'From Other Tab').id, { pinned: true }); await chrome.storage.local.set({ shelf: sh }); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(/还有 5 篇没读/.test(await txt('RD1')), '别处改了稍后读，阅读台马上跟着变：' + await txt('RD1'));
        await J(`setPrivacy(true, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await J(`return !${q('RD1', '.rd-item')} && !/example\.com|From Other Tab|篇没读/.test(${q('RD1', '')}.textContent)`), '隐私模式不显示阅读台的内容：' + await txt('RD1'));
        await J(`setPrivacy(false, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        // ---------- 项目卡 ----------
        await J(`const d = mk('project', {}); d.id = 'PJ1'; root.kids.splice(2, 0, d); save(); await render(); return 1`);
        await wait(300);
        await typeIn(q('PJ1', '.pj-name'), 'Homebase 3.0');
        await typeIn(q('PJ1', '.pj-next-t'), '写发布说明');
        await enter(q('PJ1', '.pj-add'), '写文档');
        want(await J(`return document.activeElement === ${q('PJ1', '.pj-add')}`), '加一步后输入框还在焦点上');
        await enter(q('PJ1', '.pj-add'), '跑测试');
        await J(`${q('PJ1', '.pj-step .todo-cb')}.click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const p1 = await J(`const n = locate('PJ1').n; return { n: [n.pname, n.next, n.steps.map(s => s.t + (s.done ? '✓' : ''))], prog: ${q('PJ1', '.pj-prog')}?.textContent, aria: ${q('PJ1', '.pj-prog')}?.getAttribute('aria-valuenow') }`);
        want(JSON.stringify(p1.n) === '["Homebase 3.0","写发布说明",["写文档✓","跑测试"]]' && p1.prog === '1/2' && p1.aria === '50', '项目卡：名字、下一步、步骤、进度：' + JSON.stringify(p1));
        await typeIn(q('PJ1', '.pj-step:nth-child(2) .pj-step-t'), '');
        want((await J(`return locate('PJ1').n.steps.length`)) === 1, '步骤清空就删掉');
        await enter(q('PJ1', '.pj-ladd'), 'ftp://example.com/file');
        want((await J(`return locate('PJ1').n.links.length`)) === 0, '链接只收 http(s)');
        await enter(q('PJ1', '.pj-ladd'), 'https://github.com/dodio/homebase');
        const l1 = await J(`return [...document.querySelectorAll('#page .node[data-id="PJ1"] .pj-link a')].map(a => [a.textContent, a.getAttribute('href')])`);
        want(JSON.stringify(l1) === '[["github.com","https://github.com/dodio/homebase"]]', '链接：' + JSON.stringify(l1));
        await wait(600);
        want(await J(`const all = JSON.stringify(await chrome.storage.local.get(null)); return all.includes('写发布说明') && all.includes('https://github.com/dodio/homebase')`), '项目卡改完就存（不靠别的改动顺带存）');
        await openHomebase(b, origin, { page: a }); await a.front(); await trap(); await wait(400);
        const pr = await J(`const n = locate('PJ1')?.n; return n && [n.pname, n.next, n.steps.length, n.links.length]`);
        want(JSON.stringify(pr) === '["Homebase 3.0","写发布说明",1,1]', '项目卡改的内容存下来了（重开页面还在）：' + JSON.stringify(pr));
        await J(`const d = new Date(Date.now() - 2 * 86400e3); const n = locate('PJ1').n; n.due = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); save(); await render(); return 1`);
        want(await J(`const e = ${q('PJ1', '.pj-due')}; return !!e && e.classList.contains('late') && /过了 2 天/.test(e.textContent)`), '过了截止日期：标红');
        await J(`const n = locate('PJ1').n; n.status = 'done'; save(); await render(); return 1`);
        want(await J(`return ${q('PJ1', '.project')}.classList.contains('is-done') && !${q('PJ1', '.pj-due')}.classList.contains('late')`), '完成的项目：划掉、截止不再标红');
        await J(`undo(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want((await J(`return locate('PJ1').n.status`)) === 'active', '能撤销');
        const sh = await J(`const r = HBBackup.shareLayout({ page, root }, { defaults: Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.def])) }); const n = HBTree.locate(r.root, 'PJ1')?.n; return n && [n.pname, n.next, n.steps.length, n.links.length]`);
        want(JSON.stringify(sh) === '["","",0,0]', '分享时去掉项目内容和链接：' + JSON.stringify(sh));
        // ---------- 专注计时 ----------
        await J(`const d = mk('timer', {}); d.id = 'TM1'; const d2 = mk('timer', {}); d2.id = 'TM2'; root.kids.splice(2, 0, d, d2); save(); await render();
          await timersGet(); timers = { ...timers, TM2: HBDesk.start(null, Date.now(), 50, 'work'), GONE: HBDesk.start(null, Date.now(), 5, 'work') }; await chrome.storage.local.set({ timers }); return 1`);
        await wait(400);
        const title0 = await J(`return document.title`);
        want(/专注 25 分钟/.test(await txt('TM1')) && /25:00/.test(await txt('TM1')), '计时：开始前：' + await txt('TM1'));
        await J(`${q('TM1', '.tm-acts .primary')}.click(); return 1`);
        await wait(2500); // 显示向上取整：开始后第一秒还是 25:00
        const t1 = await J(`return [timers.TM1.phase, timers.TM1.endsAt - Date.now(), ${q('TM1', '.tm-time')}.textContent, document.title]`);
        want(t1[0] === 'run' && t1[1] > 23 * 60e3 && /^24:5\d$/.test(t1[2]) && t1[3] === title0, '开始后按时间戳走、标题不变（默认关）：' + JSON.stringify(t1));
        want(await J(`return !JSON.stringify(locate('TM1').n).includes('endsAt')`), '计时状态不在布局里（不同步）');
        const keep = await J(`const s = (await chrome.storage.local.get('timers')).timers; return [!!s.TM1, s.TM2?.phase, 'GONE' in s]`);
        want(JSON.stringify(keep) === '[true,"run",false]', '别的计时不受影响，删掉的模块的状态清掉：' + JSON.stringify(keep));
        // 两个标签页
        ({ page: c } = await openHomebase(b, origin, { context: a.ctx }));
        await wait(1200, c);
        const t2 = await J(`return [timers?.TM1?.phase, document.querySelector('#page .node[data-id="TM1"] .tm-time')?.textContent]`, c);
        want(t2[0] === 'run' && /^24:5\d$/.test(t2[1] || ''), '另一个标签页也在走：' + JSON.stringify(t2));
        await J(`${q('TM1', '.tm-acts .primary')}.click(); return 1`); // 暂停
        await wait(1600);
        const t3 = await J(`return [timers.TM1.phase, ${q('TM1', '.tm-time')}.textContent]`), t3c = await J(`return [timers?.TM1?.phase, document.querySelector('#page .node[data-id="TM1"] .tm-time')?.textContent]`, c);
        await wait(1200);
        want(t3[0] === 'pause' && (await J(`return ${q('TM1', '.tm-time')}.textContent`)) === t3[1] && t3c[0] === 'pause', '暂停：不走，另一个标签页也停：' + JSON.stringify([t3, t3c]));
        await c.close(); c = null;
        await J(`${q('TM1', '.tm-acts .primary')}.click(); await new Promise(r => setTimeout(r, 300)); return 1`); // 继续
        // 重开页面接着走
        await J(`timerPut('TM1', { ...timers.TM1, endsAt: Date.now() + 10 * 60e3 }); flushSave(); return 1`);
        await openHomebase(b, origin, { page: a }); await wait(1500);
        const t4 = await J(`return ${q('TM1', '.tm-time')}?.textContent`);
        want(/^(9:5\d|10:00)$/.test(t4 || ''), '重开页面接着走：' + t4);
        await trap();
        const slept = await J(`const real = Date.now; Date.now = () => real() + 300e3; try { HBModules.tick(new Date(Date.now())); return ${q('TM1', '.tm-time')}.textContent; } finally { Date.now = real; }`);
        want(/^4:5\d$/.test(slept), '电脑睡了 5 分钟回来：剩余时间按当前时间算，不是数了几次：' + slept);
        await J(`HBModules.tick(new Date()); return 1`);
        // 到时间：计一次，没有弹窗
        await J(`window.__pops = 0; timerPut('TM1', { ...timers.TM1, endsAt: Date.now() - 1000 }); return 1`);
        await wait(1600);
        const t5 = await J(`return [timers.TM1.phase, timers.TM1.count, ${q('TM1', '')}.textContent, window.__pops, document.querySelectorAll('.toast').length]`);
        want(t5[0] === 'done' && t5[1] === 1 && /时间到/.test(t5[2]) && /今天专注了 1 次/.test(t5[2]) && /休息 5 分钟/.test(t5[2]) && t5[3] === 0 && t5[4] === 0, '到时间：计一次、只在卡片上显示、没有弹窗：' + JSON.stringify(t5));
        await wait(1200);
        want((await J(`return timers.TM1.count`)) === 1, '只计一次');
        // 标题提示（可选）
        await J(`locate('TM1').n.titleCue = true; save(); ${q('TM1', '.tm-acts .primary')}.click(); await new Promise(r => setTimeout(r, 1400)); return 1`);
        const t6 = await J(`return document.title`);
        want(/^\d+:\d\d · /.test(t6), '打开标题提示后显示剩余时间：' + t6);
        await J(`locate('TM1').n.titleCue = false; save(); await new Promise(r => setTimeout(r, 1400)); return 1`);
        want((await J(`return document.title`)) === title0, '关掉后标题换回来');
        await J(`${q('TM1', '.tm-acts .b:not(.primary)')}.click(); await new Promise(r => setTimeout(r, 300)); return 1`); // 放弃
        want((await J(`return timers.TM1.phase`)) === 'idle', '放弃后回到开始前');
        want((await J(`return window.__pops`)) === 0 && !(await J(`return (window.__hbErrors || []).length`)), '没有弹窗、没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { if (c) await c.close(); await a.close(); }
      return fails;
    },
  },
  {
    name: 'onboarding',
    desc: '首次安装的三步引导（HB-017）：全新安装才弹、已有布局不弹；起点有 5 个、默认像 Chrome；选了马上换、但不保存；网站从哪来（书签栏、最常访问要点了才请求权限、拒绝也能继续、极简起点没有网站图标）；颜色；完成后保存、记下用了几秒、一次撤销回默认；三次点击就能完成；跳过、Esc 都换回默认主页、不保存；完成或跳过后重开不再弹；从不请求读浏览记录；没有报错',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const FRESH = { onboard: true, without: ['topSites', 'history'] };
      const pages = [];
      const open = async (seed = FRESH, page = null) => { const r = await openHomebase(b, origin, page ? { page } : { seed }); if (!page) pages.push(r.page); await r.page.front();
        await r.page.eval(`(() => { const req = chrome.permissions.request; window.__perm = []; chrome.permissions.request = (o) => { __perm.push(...(o.permissions || []), ...(o.origins || [])); return req(o); }; return 1; })()`);
        return r.page; };
      try {
        const J = async (p, js) => JSON.parse(await p.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (p, ms) => J(p, `await new Promise(r => setTimeout(r, ${ms})); return 1`);
        const click = (p, sel) => J(p, `document.querySelector(${JSON.stringify(sel)}).click(); await new Promise(r => setTimeout(r, 250)); return 1`);
        const state = (p) => J(p, `const d = document.querySelector('.onb-card'); const st = await chrome.storage.local.get(['layout', 'onboard']);
          const main = HBTree.findRole(root, 'main'); let sc = null; walk(main, n => { if (!sc && n.type === 'shortcuts') sc = n; });
          return { open: !!d, title: d?.querySelector('h3')?.textContent, step: d?.querySelector('.onb-n')?.textContent, opts: [...(d?.querySelectorAll('.onb-opt') || [])].map(o => o.dataset.v + (o.getAttribute('aria-pressed') === 'true' ? '*' : '')),
            types: (main?.kids || []).map(n => n.type), mode: page.mode, src: sc?.source || null, saved: !!st.layout, rec: st.onboard || null, focus: document.activeElement?.className || '', perm: window.__perm,
            hint: d?.querySelector('.onb-hint')?.textContent || '', msg: d?.querySelector('.onb-msg')?.textContent || '' }`);
        // ---------- 完成 ----------
        const a = await open();
        await wait(a, 700);
        let s = await state(a);
        want(s.open && s.title === '欢迎使用 Homebase' && s.step === '第 1 步，共 3 步' && JSON.stringify(s.opts) === '["chrome*","research","dev","work","minimal"]' && /onb-next/.test(s.focus),
          '全新安装弹出引导：5 个起点，默认像 Chrome，焦点在「下一步」：' + JSON.stringify(s));
        want(JSON.stringify(s.types) === '["logo","search","shortcuts"]' && !s.saved && !s.rec, '一开始是默认主页，什么都没存：' + JSON.stringify(s));
        const mode0 = s.mode;
        want(await J(a, `const d = document.querySelector('.onb-card'); return d.getAttribute('role') === 'dialog' && d.getAttribute('aria-modal') === 'true'`), '是模态对话框');
        await click(a, '.onb-opt[data-v="dev"]');
        s = await state(a);
        want(s.types.includes('worldclock') && s.opts[2] === 'dev*' && /onb-opt/.test(s.focus) && !s.saved, '选「开发」：后面的页面马上换、焦点留在选中的那个、还没保存：' + JSON.stringify(s));
        await click(a, '.onb-next');
        s = await state(a);
        want(s.step === '第 2 步，共 3 步' && JSON.stringify(s.opts) === '["default*","bookmarks","top"]' && s.src === 'list', '第 2 步：网站从哪来：' + JSON.stringify(s));
        await click(a, '.onb-opt[data-v="bookmarks"]');
        want((await state(a)).src === 'bookmarks', '选书签栏');
        want(JSON.stringify((await state(a)).perm) === '[]', '还没请求任何权限');
        await click(a, '.onb-opt[data-v="top"]'); await wait(a, 300);
        s = await state(a);
        want(s.src === 'top' && s.opts[2] === 'top*' && JSON.stringify(s.perm) === '["topSites"]', '选最常访问：这时才请求读取最常访问的网站：' + JSON.stringify(s));
        await click(a, '.onb-next');
        s = await state(a);
        want(s.step === '第 3 步，共 3 步' && JSON.stringify(s.opts) === '["keep*","auto","light","dark"]' && /⌘K|Ctrl\+K/.test(await J(a, `return document.querySelector('.onb-tips').textContent`)), '第 3 步：颜色和提示：' + JSON.stringify(s));
        const devMode = (await state(a)).mode;
        await click(a, '.onb-opt[data-v="light"]');
        want(devMode === 'dark' && (await state(a)).mode === 'light', '「开发」本来是深色，选浅色后页面马上换：' + devMode);
        await click(a, '.onb-card .row button:not(.primary):not(.onb-skip)'); // 上一步
        want((await state(a)).step === '第 2 步，共 3 步' && (await state(a)).src === 'top', '上一步：选过的还在');
        await click(a, '.onb-next');
        await click(a, '.onb-next'); await wait(a, 600);
        s = await state(a);
        want(!s.open && s.saved && s.types.includes('worldclock') && s.mode === 'light' && s.src === 'top', '完成：保存了：' + JSON.stringify(s));
        want(s.rec && s.rec.done === 'done' && s.rec.start === 'dev' && s.rec.sites === 'top' && s.rec.mode === 'light' && Number.isInteger(s.rec.secs) && s.rec.secs < 60, '记下了选了什么、用了几秒：' + JSON.stringify(s.rec));
        const st1 = await J(a, `const L = (await chrome.storage.local.get('layout')).layout; return [L.page.mode, JSON.stringify(L.root).includes('worldclock'), [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')]`);
        want(st1[0] === 'light' && st1[1] && /主页设置好了/.test(st1[2]) && /撤销/.test(st1[2]), '存下的布局和提示：' + JSON.stringify(st1));
        await J(a, `[...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click(); await new Promise(r => setTimeout(r, 500)); return 1`);
        s = await state(a);
        want(JSON.stringify(s.types) === '["logo","search","shortcuts"]' && s.mode === mode0, '一次撤销回到默认主页（颜色也回去）：' + JSON.stringify(s));
        await J(a, `flushSave(); return 1`);
        await open(null, a); await wait(a, 700);
        want(!(await state(a)).open, '完成以后重开不再弹');
        want(!(await J(a, `return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(a, `return window.__hbErrors`)));
        // ---------- 最快：三次点击 ----------
        const q = await open();
        await wait(q, 700);
        const t0 = Date.now();
        for (let i = 0; i < 3; i++) await click(q, '.onb-next');
        await wait(q, 300);
        s = await state(q);
        want(!s.open && s.saved && s.rec?.done === 'done' && s.rec.start === 'chrome' && JSON.stringify(s.types) === '["logo","search","shortcuts"]' && Date.now() - t0 < 10000, '连点三次「下一步 / 完成」就有可用的主页：' + JSON.stringify(s));
        // ---------- 拒绝权限、极简起点 ----------
        const d = await open({ ...FRESH, deny: true });
        await wait(d, 700);
        await click(d, '.onb-next');
        await click(d, '.onb-opt[data-v="top"]'); await wait(d, 300);
        s = await state(d);
        want(s.src === 'list' && s.opts[0] === 'default*' && /没有允许读取/.test(s.msg) && s.open, '拒绝读取最常访问：留在原来的选择、说明一下、还能继续：' + JSON.stringify(s));
        await click(d, '.onb-card .row button:not(.primary):not(.onb-skip)');
        await click(d, '.onb-opt[data-v="minimal"]');
        await click(d, '.onb-next');
        s = await state(d);
        want(s.opts.length === 0 && /没有网站图标/.test(s.hint), '极简起点：没有网站图标，就不问网站从哪来：' + JSON.stringify(s));
        // ---------- 跳过 ----------
        await click(d, '.onb-skip'); await wait(d, 400);
        s = await state(d);
        want(!s.open && !s.saved && s.rec?.done === 'skip' && JSON.stringify(s.types) === '["logo","search","shortcuts"]' && s.mode === mode0, '跳过：换回默认主页、不保存、记下跳过：' + JSON.stringify(s));
        want(/先用默认的主页/.test(await J(d, `return [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')`)), '跳过后有提示怎么以后再换');
        await open(null, d); await wait(d, 700);
        want(!(await state(d)).open, '跳过以后重开不再弹');
        // ---------- Esc ----------
        const e = await open();
        await wait(e, 700);
        await click(e, '.onb-opt[data-v="research"]');
        await J(e, `document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        s = await state(e);
        want(!s.open && !s.saved && s.rec?.done === 'skip' && JSON.stringify(s.types) === '["logo","search","shortcuts"]', 'Esc 也是跳过：' + JSON.stringify(s));
        want([a, q, d, e].length && JSON.stringify(s.perm) === '[]', '没选最常访问就不请求任何权限');
        // ---------- 已有布局不弹 ----------
        const o = await open({ ...typical(), onboard: true });
        await wait(o, 700);
        want(!(await state(o)).open, '已经有布局（比如从别的版本升级）不弹');
        for (const p of [q, d, e, o]) want(!(await J(p, `return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(p, `return window.__hbErrors`)));
      } finally { for (const p of pages) await p.close().catch(() => {}); }
      return fails;
    },
  },
  {
    name: 'habit-tracker',
    desc: '习惯追踪（HB-052 拆出来的第一项）：空的时候有提示、回车加习惯后输入框还在焦点上、今天打卡和补前几天、连续天数和今天完成几个、改名、名字清空就删、显示 14 天、过了零点换成新的一天、改完就存（重开页面还在）、另一个标签页跟着变、能撤销、坏数据不出错、最多 12 个、隐私模式换成占位、分享时去掉内容、没有弹窗和报错',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      let c = null;
      try {
        const J = async (js, p = a) => JSON.parse(await p.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms, p = a) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`, p);
        const q = (sel) => `document.querySelector('#page .node[data-id="HB1"] ${sel}')`;
        const qa = (sel) => `[...document.querySelectorAll('#page .node[data-id="HB1"] ${sel}')]`;
        const enter = (v) => J(`const e = ${q('.hb-add')}; e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        const click = (sel) => J(`${sel}.click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const view = () => J(`return { names: ${qa('.hb-name')}.map(e => e.textContent), on: ${qa('.hb-row > .todo-cb')}.map(e => e.getAttribute('aria-pressed')),
          streak: ${qa('.hb-row')}.map(r => r.querySelector('.hb-streak')?.textContent || ''), dots: ${qa('.hb-row:first-child .hb-dot')}.map(e => e.classList.contains('on') ? 1 : 0).join(''),
          foot: ${q('.hb-foot')}?.textContent || '' }`);
        const trap = () => J(`window.__pops = 0; for (const k of ['alert', 'confirm', 'prompt']) window[k] = () => { __pops++; };
          window.Notification = class { constructor() { __pops++; } static requestPermission() { __pops++; return Promise.resolve('denied'); } }; return 1`);
        await trap();
        await J(`const d = mk('habit', {}); d.id = 'HB1'; root.kids.splice(2, 0, d); save(); await render(); return 1`);
        await wait(300);
        const e0 = await J(`const n = locate('HB1').n; return [${q('.empty')}?.textContent || '', ${q('h4')}?.textContent, n.days, n.showStreak, JSON.stringify(n.habits), document.querySelector('#page .node[data-id="HB1"]').classList.contains('card')]`);
        want(/早睡/.test(e0[0]) && e0[1] === '每天' && e0[2] === 7 && e0[3] === true && e0[4] === '[]', '新加的习惯卡片：空的时候有提示，默认显示 7 天和连续天数：' + JSON.stringify(e0));
        await enter('  早睡  ');
        want(await J(`return document.activeElement === ${q('.hb-add')} && ${q('.hb-add')}.value === ''`), '回车加习惯后输入框清空、还在焦点上');
        await enter('喝水');
        await click(q('.hb-row:first-child > .todo-cb'));
        await click(`${qa('.hb-row:first-child .hb-dot')}.at(-2)`); // 补昨天
        const v1 = await view();
        want(JSON.stringify(v1) === JSON.stringify({ names: ['早睡', '喝水'], on: ['true', 'false'], streak: ['连续 2 天', ''], dots: '0000011', foot: '今天完成 1/2' }), '今天打卡、补昨天、连续天数、今天完成几个：' + JSON.stringify(v1));
        const st1 = await J(`const n = locate('HB1').n, t = HBHabit.dayNum(Date.now()); return [n.logEnd === HBHabit.dayStr(t), n.habits[0].log, n.habits[1].log, ${q('.hb-row:first-child .hb-dot.today')}?.getAttribute('aria-pressed'), ${q('.hb-row:first-child .hb-streak')}?.title]`);
        want(st1[0] && st1[1] === '3' && st1[2] === '' && st1[3] === 'true' && /最长连续 2 天，最近 30 天打卡 2 天/.test(st1[4]), '存在模块里的记录（很短）和提示：' + JSON.stringify(st1));
        await click(`${qa('.hb-row:first-child .hb-dot')}.at(-2)`);
        await click(`${qa('.hb-row:first-child .hb-dot')}.at(-2)`);
        want((await view()).streak[0] === '连续 2 天', '再点一次取消、再点又打上');
        await J(`const e = ${q('.hb-row:first-child .hb-name')}; e.focus(); e.textContent = '十一点前睡'; e.blur(); await new Promise(r => setTimeout(r, 400)); return 1`);
        await J(`const e = ${q('.hb-row:nth-child(2) .hb-name')}; e.focus(); e.textContent = '  '; e.blur(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(JSON.stringify((await view()).names) === '["十一点前睡"]', '改名；名字清空就删掉：' + JSON.stringify((await view()).names));
        await enter('读 20 页书');
        await J(`const n = locate('HB1').n; n.days = 14; save(); await render(); return 1`);
        const w14 = await J(`return [${qa('.hb-row:first-child .hb-dot')}.length, ${q('.hb-row')}.classList.contains('wide'), ${q('.hb-dots')}.getAttribute('aria-label')]`);
        want(JSON.stringify(w14) === '[14,true,"最近 14 天"]', '显示 14 天：' + JSON.stringify(w14));
        await J(`const n = locate('HB1').n; n.showStreak = false; save(); await render(); return 1`);
        want(await J(`return ${qa('.hb-streak')}.length === 0 && ${qa('.hb-row')}.length === 2`), '关掉「显示连续天数」');
        await J(`const n = locate('HB1').n; n.showStreak = true; save(); await render(); return 1`);
        await wait(600);
        want(await J(`return JSON.stringify(await chrome.storage.local.get(null)).includes('十一点前睡')`), '打卡和改名改完就存');
        // 另一个标签页
        ({ page: c } = await openHomebase(b, origin, { context: a.ctx }));
        await wait(500, c);
        await click(q('.hb-row:nth-child(2) > .todo-cb'));
        await wait(1200);
        const other = await J(`return [...document.querySelectorAll('#page .node[data-id="HB1"] .hb-row > .todo-cb')].map(e => e.getAttribute('aria-pressed'))`, c);
        want(JSON.stringify(other) === '["true","true"]', '另一个标签页跟着变：' + JSON.stringify(other));
        await c.close(); c = null;
        await J(`undo(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(JSON.stringify((await view()).on) === '["true","false"]', '能撤销：' + JSON.stringify((await view()).on));
        await J(`flushSave(); return 1`);
        await openHomebase(b, origin, { page: a }); await a.front(); await trap(); await wait(500);
        const re = await view();
        want(JSON.stringify(re.names) === '["十一点前睡","读 20 页书"]' && re.streak[0] === '连续 2 天' && re.dots.length === 14, '重开页面还在：' + JSON.stringify(re));
        // 过了零点：每秒的 tick 换成新的一天；今天还没打，连续天数不断
        const jump = (days) => J(`const R = window.__RealDate || (window.__RealDate = Date), off = ${days} * 86400e3;
          window.Date = class extends R { constructor(...x) { super(...(x.length ? x : [R.now() + off])); } static now() { return R.now() + off; } };
          HBModules.tick(); await new Promise(r => setTimeout(r, 500)); return 1`);
        await jump(1);
        const d1 = await view();
        want(JSON.stringify(d1.on) === '["false","false"]' && d1.streak[0] === '连续 2 天' && d1.dots.endsWith('110') && d1.foot === '今天完成 0/2', '过了零点换成新的一天，连续天数还在：' + JSON.stringify(d1));
        await jump(2);
        const d2 = await view();
        want(d2.streak[0] === '' && d2.dots.endsWith('1100'), '断了一天：连续天数没了，记录还在：' + JSON.stringify(d2));
        await J(`window.Date = window.__RealDate; HBModules.tick(); await new Promise(r => setTimeout(r, 500)); return 1`);
        want((await view()).streak[0] === '连续 2 天', '时间换回来');
        // 坏数据
        await J(`const n = locate('HB1').n; n.habits = [{ id: 'x', t: '坏的', log: 'zz' }, 'bad', null, { t: '' }, { id: 'x', t: '同 id' }]; n.logEnd = '2026-02-30'; save(); await render(); return 1`);
        const bad = await view();
        want(JSON.stringify(bad.names) === '["坏的","同 id"]' && bad.dots === '0'.repeat(14), '坏数据不出错：' + JSON.stringify(bad));
        await click(q('.hb-row:first-child .todo-x'));
        want(await J(`return JSON.stringify(locate('HB1').n.habits.map(h => h.t))`) === '["同 id"]', '点删除按钮删掉这个习惯');
        await J(`const n = locate('HB1').n; n.habits = Array.from({ length: 12 }, (_, i) => ({ id: 'h' + i, t: 'H' + i })); save(); await render(); return 1`);
        want(await J(`return ${qa('.hb-row')}.length === 12 && !${q('.hb-add')}`), '最多 12 个，满了不再显示输入框');
        // 隐私、分享
        await J(`const n = locate('HB1').n; n.habits = [{ id: 'p', t: 'SecretHabit', log: '1' }]; n.logEnd = HBHabit.dayStr(HBHabit.dayNum(Date.now())); save(); await render(); setPrivacy(true, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await J(`return !${q('.hb-row')} && !/SecretHabit/.test(${q('')}.textContent)`), '隐私模式不显示习惯：' + await J(`return ${q('')}.textContent`));
        await J(`setPrivacy(false, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        const sh = await J(`const r = HBBackup.shareLayout({ page, root }, { defaults: Object.fromEntries(Object.entries(TYPES).map(([k, t]) => [k, t.def])) }); const n = HBTree.locate(r.root, 'HB1')?.n; return n && [JSON.stringify(n.habits), n.logEnd, n.days, n.title]`);
        want(JSON.stringify(sh) === '["[]","",14,"每天"]', '分享时去掉习惯和记录，留下设置：' + JSON.stringify(sh));
        want(await J(`return typeIco('habit').innerHTML !== typeIco('no-such-type').innerHTML && typeIco('habit').innerHTML === icoEl('habitmod', 'ti').innerHTML`), '习惯追踪有自己的图标（不是通用的）');
        want((await J(`return window.__pops`)) === 0 && !(await J(`return (window.__hbErrors || []).length`)), '没有弹窗、没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { if (c) await c.close(); await a.close(); }
      return fails;
    },
  },
  {
    name: 'weather-one-request',
    desc: '同一个城市有几个天气模块时，打开页面只请求一次（找城市 + 天气，一共 2 个请求）；缓存在时不再请求；不同城市各请求一次',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      const base = a.fakes; let calls = [];
      a.fakes = (u) => { if (u.includes('open-meteo')) calls.push(u.includes('geocoding') ? 'geo' : 'wx'); return base(u); };
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        await J(`await new Promise(r => setTimeout(r, 800)); return 1`);
        await J(`for (const k of Object.keys(wxMem)) delete wxMem[k]; await chrome.storage.local.remove('wxCache'); geoMem.clear();
          for (const id of ['W1', 'W2', 'W3']) { const d = mk('weather', { city: id === 'W3' ? ' testville ' : 'Testville' }); d.id = id; root.kids.splice(1, 0, d); }
          save(); return 1`);
        calls = [];
        await J(`await render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(JSON.stringify(calls.sort()) === '["geo","wx"]', '同一个城市（大小写、空格不同也算）几个天气模块只请求一次：' + JSON.stringify(calls));
        const shown = await J(`return ['W1', 'W2', 'W3'].map(id => /13°/.test(document.querySelector('#page .node[data-id="' + id + '"]').textContent))`);
        want(shown.every(Boolean), '几个模块都显示了天气：' + JSON.stringify(shown));
        calls = [];
        await J(`await render(); await new Promise(r => setTimeout(r, 800)); return 1`);
        want(calls.length === 0, '缓存在时不再请求：' + JSON.stringify(calls));
        await J(`for (const k of Object.keys(wxMem)) delete wxMem[k]; await chrome.storage.local.remove('wxCache'); geoMem.clear(); locate('W2').n.city = 'Otherville'; save(); return 1`);
        calls = [];
        await J(`await render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(calls.length === 4, '两个城市各请求一次：' + JSON.stringify(calls));
        // 取失败以后，下次还能再取（正在取的记录要清掉）
        await J(`for (const k of Object.keys(wxMem)) delete wxMem[k]; await chrome.storage.local.remove('wxCache'); geoMem.clear(); return 1`);
        a.fakes = (u) => u.includes('open-meteo') ? { type: 'application/json', body: '{"results":[]}' } : base(u);
        await J(`await render(); await new Promise(r => setTimeout(r, 1000)); return 1`);
        want(await J(`return /找不到/.test(document.querySelector('#page .node[data-id="W1"]').textContent) && Object.keys(wxPending).length === 0`), '取失败有提示，没有留下正在取的记录');
        a.fakes = (u) => { if (u.includes('open-meteo')) calls.push('x'); return base(u); };
        await J(`await render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(await J(`return /13°/.test(document.querySelector('#page .node[data-id="W1"]').textContent)`), '失败以后重新打开能取到');
        want(!(await J(`return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'field-hints',
    desc: '设置项写了说明的，在设置项下面显示（以前只有「允许」按钮有）：背景的「动态效果」；「允许」按钮的说明不重复显示',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        await J(`setEditing(true); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#side .tabs button')].find(b => b.textContent === '页面').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const h = await J(`const f = document.querySelector('#side .f[data-k="bgFx"]'); const s = f?.querySelector('.f-hint'); return f && s ? [s.textContent, getComputedStyle(s).display, s.getBoundingClientRect().height > 0, s.getBoundingClientRect().left >= f.querySelector('select').getBoundingClientRect().left - 1] : null`);
        want(h && /很轻的动画/.test(h[0]) && h[1] !== 'none' && h[2] && h[3], '「动态效果」下面显示说明，和控件对齐：' + JSON.stringify(h));
        // 「允许」按钮（可选权限）的说明还是只有一份
        const perm = await J(`const d = document.createElement('div'); d.append(field({ k: 'x', label: 'L', t: 'perm', perm: 'history', hint: 'H' }, {}, () => {})); return [d.querySelectorAll('.hint').length, d.querySelectorAll('.f-hint').length]`);
        want(JSON.stringify(perm) === '[1,0]', '「允许」按钮的说明不重复：' + JSON.stringify(perm));
        const none = await J(`const d = document.createElement('div'); d.append(field({ k: 'x', label: 'L', t: 'toggle' }, {}, () => {})); return d.querySelectorAll('.hint').length`);
        want(none === 0, '没写说明的不多出空行');
        want(!(await J(`return (window.__hbErrors || []).length`)) && !(await J(`return __hbA11y.lowContrast().length`)), '没有报错、说明文字对比度够：' + JSON.stringify(await J(`return [window.__hbErrors, __hbA11y.lowContrast()]`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'first-install-sites',
    desc: '全新安装时默认主页放用户自己的网站：先书签栏（书签栏上直接放的、再文件夹第一层的），不够用最常访问的补，都没有才用自带的；是复制的、不改书签、先不保存；已有布局不动；引导第 2 步写明放了几个；引导和「更多 › 关于」里说明怎么隐藏 Chrome 底部的「自定义 Chrome」那一栏',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const L = (id, title, url) => ({ id: String(id), title, url }), F = (id, title, children) => ({ id: String(id), title, children });
      const emptyBar = F(0, '', [F(1, '书签栏', [F(10, '空文件夹', [])]), F(2, '其他书签', [L(3, 'Other', 'https://other.example/')])]);
      const look = async (seed) => {
        const { page: a } = await openHomebase(b, origin, { seed });
        try {
          return JSON.parse(await a.eval(`(async () => { await new Promise(r => setTimeout(r, 400)); let sc = null; walk(root, n => { if (!sc && n.type === 'shortcuts') sc = n; });
            const st = await chrome.storage.local.get('layout');
            return JSON.stringify({ src: sc?.source, urls: (sc?.links || []).map(l => l.url), titles: (sc?.links || []).map(l => l.title), shown: document.querySelectorAll('.node[data-type=shortcuts] a[href]').length,
              saved: !!st.layout, errs: (window.__hbErrors || []).length }); })()`));
        } finally { await a.close(); }
      };
      // 1. 书签栏有网站：先放书签栏上直接放的（Search），再各个文件夹第一层的；最多 10 个
      let s = await look({ without: ['history'] });
      want(s.src === 'list' && s.urls.length === 10 && s.urls[0] === 'https://search.example.com/' && s.urls[1] === 'https://example.com/' && !s.urls.includes('https://board.example.org/') && s.shown === 10,
        '书签栏的网站放进来了（先直接放的，文件夹只看第一层，最多 10 个）：' + JSON.stringify(s));
      want(!s.saved && !s.errs, '先不保存、没有报错：' + JSON.stringify(s));
      // 2. 书签栏没有网站：用最常访问的（只要网页，chrome:// 不要）
      s = await look({ bookmarks: emptyBar, without: ['history'] });
      want(JSON.stringify(s.urls) === '["https://example.com/","https://www.wikipedia.org/","https://github.com/"]' && s.titles[0] === 'Example Domain', '书签栏是空的：用最常访问的：' + JSON.stringify(s));
      // 3. 都没有（没给读取最常访问的权限）：用自带的几个
      s = await look({ bookmarks: emptyBar, without: ['history', 'topSites'] });
      want(s.urls[0] === 'https://www.youtube.com/' && s.urls.length === 5, '都没有：用自带的：' + JSON.stringify(s));
      // 4. 已有布局（网站图标是自己的列表）：不动
      const t = typical();
      let want0 = null; JSON.stringify(t.local.layout, (k, v) => { if (!want0 && v && v.type === 'shortcuts') want0 = v; return v; });
      want0.source = 'list';
      s = await look(t);
      want(s.src === 'list' && s.urls.length === 5 && JSON.stringify(s.urls) === JSON.stringify(want0.links.map(l => l.url)), '已有布局里的网站不变：' + JSON.stringify(s.urls));
      // 5. 引导：第 2 步写明放了几个；第 3 步和「更多 › 关于」里有隐藏底栏的说明；在主页上删掉一个不影响书签
      const { page: a } = await openHomebase(b, origin, { seed: { onboard: true, without: ['history', 'topSites'] } });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const click = (sel) => J(`document.querySelector(${JSON.stringify(sel)}).click(); await new Promise(r => setTimeout(r, 250)); return 1`);
        await J(`await new Promise(r => setTimeout(r, 600)); return 1`);
        await click('.onb-next');
        const o = await J(`const d = document.querySelector('.onb-opt[data-v="default"]'); return [d?.querySelector('strong')?.textContent, d?.querySelector('small')?.textContent, d?.getAttribute('aria-pressed')]`);
        want(o[0] === '你书签栏里的网站' && /已经放了 10 个/.test(o[1]) && /不影响书签/.test(o[1]) && o[2] === 'true', '第 2 步：默认选「你书签栏里的网站」，写明放了几个、不影响书签：' + JSON.stringify(o));
        await click('.onb-next');
        const tip = await J(`return [...document.querySelectorAll('.onb-tips li')].map(l => l.textContent).find(t => /自定义 Chrome/.test(t)) || null`);
        want(tip && /右键/.test(tip) && /关不掉/.test(tip), '第 3 步说明怎么隐藏底部那一栏：' + tip);
        await click('.onb-next');
        const bm0 = await J(`return JSON.stringify(__hbMock.bookmarks)`);
        const done = await J(`await new Promise(r => setTimeout(r, 500)); let sc = null; walk(root, n => { if (!sc && n.type === 'shortcuts') sc = n; }); sc.links.shift(); commit(); flushSave?.(); await new Promise(r => setTimeout(r, 400));
          const st = await chrome.storage.local.get('layout'); let ss = null; JSON.stringify(st.layout, (k, v) => { if (!ss && v && v.type === 'shortcuts') ss = v; return v; }); return [ss?.links?.length, ss?.links?.[0]?.url]`);
        want(done[0] === 9 && done[1] === 'https://example.com/', '完成后保存；在主页上删掉一个：' + JSON.stringify(done));
        want(await J(`return JSON.stringify(__hbMock.bookmarks)`) === bm0, '书签没有变');
        await J(`setEditing(true); await new Promise(r => setTimeout(r, 300)); document.querySelector('#side .tabs button[data-tab="more"]').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const about = await J(`return [...document.querySelectorAll('#side .hint')].map(h => h.textContent).find(t => /自定义 Chrome/.test(t)) || null`);
        want(about === tip, '「更多 › 关于」里也有这条说明：' + about);
        want(!(await J(`return (window.__hbErrors || []).length`)) && !(await J(`return __hbA11y.lowContrast().length`)), '没有报错、对比度够：' + JSON.stringify(await J(`return [window.__hbErrors, __hbA11y.lowContrast()]`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'data-samples',
    desc: '数据卡示例和本机密钥（HB-047）：GitHub 仓库、JSON 数值、日程（ICS）三个示例一点就能用、能撤销；地址里直接写密钥的不读；{key} 用本机密钥代替，密钥不进布局、导出、同步和缓存的键',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      const base = a.fakes; const F = {};
      const fake = (u) => { for (const [k, v] of Object.entries(F)) if (u.startsWith(k)) return v; return base(u); };
      a.fakes = fake;
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const wait = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        const card = `document.querySelector('#page .node[data-id="DS1"] .dcard')`;
        const txt = () => J(`return ${card}?.textContent || ''`);
        const side = (q) => `document.querySelector('#side ${q}')`;
        const btn = (t) => `[...document.querySelectorAll('#side .dc-samples button')].find(x => x.textContent === '${t}')`;
        F['https://api.github.com/repos/octocat/Hello-World'] = { type: 'application/json', body: JSON.stringify({ full_name: 'octocat/Hello-World', html_url: 'https://github.com/octocat/Hello-World', description: 'My first repository', stargazers_count: 2345, forks_count: 12, open_issues_count: 3, pushed_at: new Date(Date.now() - 2 * 86400e3).toISOString() }) };
        await J(`await chrome.permissions.request({ origins: ['https://api.github.com/*', 'https://cal.example.com/*', 'https://api.example.com/*'] });
          const d = mk('data', {}); d.id = 'DS1'; root.kids.splice(2, 0, d); save(); await render(); setEditing(true); select('DS1'); return 1`);
        await wait(400);
        // A. GitHub 示例：仓库名不对时提示、对了就换成示例
        want(await J(`return !!${side('.dc-samples')} && !!${side('.dc-key input[type=password]')}`), '编辑面板里有示例和本机密钥');
        await J(`const r = ${side('.dc-repo')}; r.value = 'not a repo'; ${btn('GitHub 仓库')}.click(); return 1`);
        want((await J(`return locate('DS1').n.url`)) === '', '仓库名不对时不改');
        await J(`const r = ${side('.dc-repo')}; r.value = 'https://github.com/octocat/Hello-World/'; ${btn('GitHub 仓库')}.click(); return 1`);
        await wait(1200);
        const g = await J(`const n = locate('DS1').n; return { url: n.url, as: n.as, refresh: n.refresh }`);
        want(g.url === 'https://api.github.com/repos/octocat/Hello-World' && g.as === 'json' && g.refresh === '30', 'GitHub 示例的设置：' + JSON.stringify(g));
        const tg = await txt();
        want(/octocat\/Hello-World/.test(tg) && /★ 2,345/.test(tg) && /3 个未关闭/.test(tg) && /最近提交 (前天|2 ?天前)/.test(tg) && await J(`return ${card}.querySelector('a')?.getAttribute('href')`) === 'https://github.com/octocat/Hello-World', 'GitHub 示例显示：' + tg);
        // B. 撤销回到空的
        await J(`undo(); await new Promise(r => setTimeout(r, 600)); return 1`);
        want((await J(`return locate('DS1').n.url`)) === '' && /填写数据地址/.test(await txt()), '示例能撤销');
        // C. JSON 数值
        F['https://api.example.com/temp'] = { type: 'application/json', body: JSON.stringify({ label: 'Office', value: 21.5, unit: '°C' }) };
        await J(`select('DS1'); await new Promise(r => setTimeout(r, 200)); ${btn('JSON 数值')}.click(); const n = locate('DS1').n; n.url = 'https://api.example.com/temp'; save(); await render(); return 1`);
        await wait(1200);
        const tn = await txt();
        want(/Office/.test(tn) && /21\.5/.test(tn) && /°C/.test(tn), 'JSON 数值示例：' + tn);
        // D. 日程：地址里直接写了私密地址 → 不读
        const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'SUMMARY:Team sync', 'DTSTART:' + (() => { const d = new Date(Date.now() + 86400e3); return d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0') + 'T093000'; })(), 'RRULE:FREQ=WEEKLY;COUNT=3', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
        const SECRET = 'private-0123456789abcdef';
        F['https://cal.example.com/ical/' + SECRET + '/basic.ics'] = { type: 'text/calendar', body: ics };
        await J(`select('DS1'); await new Promise(r => setTimeout(r, 200)); ${btn('日程（ICS）')}.click(); const n = locate('DS1').n; n.url = 'https://cal.example.com/ical/${SECRET}/basic.ics'; save(); await render(); return 1`);
        await wait(800);
        const before = a.external.filter(u => u.includes('cal.example.com')).length;
        want(/像是有密钥（私密日历地址）/.test(await txt()) && before === 0, '地址里直接写密钥：不读、说明原因：' + JSON.stringify([await txt(), before]));
        // E. {key} 但没填密钥
        await J(`const n = locate('DS1').n; n.url = 'https://cal.example.com/ical/{key}/basic.ics'; save(); await render(); return 1`);
        await wait(500);
        want(/要用本机密钥/.test(await txt()), '{key} 没填密钥时说明：' + await txt());
        // F. 填上本机密钥：读到日程
        await J(`select('DS1'); await new Promise(r => setTimeout(r, 200)); const i = ${side('.dc-key input')}; i.value = '${SECRET}'; i.dispatchEvent(new Event('change')); return 1`);
        await wait(1500);
        const tc = await txt();
        want(/接下来/.test(tc) && (tc.match(/Team sync/g) || []).length === 3, '填上本机密钥后读到日程（重复 3 次）：' + tc);
        // G. 密钥不进布局、导出、同步和缓存的键
        const where = await J(`flushSave(); await new Promise(r => setTimeout(r, 300)); const st = window.__hbMock;
          return { inLayout: JSON.stringify(root).includes('${SECRET}'), inSync: JSON.stringify(st.sync).includes('${SECRET}'),
            inCacheKeys: Object.keys(st.local.dataCache || {}).some(k => k.includes('${SECRET}')), cacheKey: Object.keys(st.local.dataCache || {}).some(k => k.includes('{key}')),
            stored: (st.local.dataSecrets || {}).DS1 }`);
        want(!where.inLayout && !where.inSync && !where.inCacheKeys && where.cacheKey && where.stored === SECRET, '密钥只在 dataSecrets 里：' + JSON.stringify(where));
        const exp = await J(`return JSON.stringify(HBBackup.buildBackup({ page, root, bgImage, avatarImage, myTpl, myThemes, spaces: HBSpaces.forBackup(spaces), shelf }, { app: 'test' }))`);
        want(typeof exp === 'string' && !exp.includes(SECRET) && exp.includes('{key}'), '备份里没有密钥');
        // H. 密钥清空：又回到说明
        await J(`select('DS1'); await new Promise(r => setTimeout(r, 200)); const i = ${side('.dc-key input')}; i.value = ''; i.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(/要用本机密钥/.test(await txt()) && !(await J(`return 'DS1' in (window.__hbMock.local.dataSecrets || {})`)), '清空密钥后不读、也不存');
        // I. {key} 放在网站名里
        await J(`const n = locate('DS1').n; n.url = 'https://{key}.example.com/a'; save(); await render(); return 1`);
        await wait(400);
        want(/不能放在网站名里/.test(await txt()), '{key} 在网站名里：' + await txt());
        // J. 删掉的卡片留下的密钥：重开页面后清掉；还在的卡片的密钥保留
        await J(`const d = mk('data', { url: 'https://cal.example.com/{key}' }); d.id = 'DS2'; root.kids.push(d); save(); await dataSecretSet('DS2', 'keep-me'); await dataSecretSet('GONE1', 'old'); flushSave(); return 1`);
        await wait(300);
        await openHomebase(b, origin, { page: a }); a.fakes = fake;
        await wait(6000);
        const left = await J(`return window.__hbMock.local.dataSecrets`);
        want(left && left.DS2 === 'keep-me' && !('GONE1' in left), '删掉的卡片的密钥清掉、还在的保留：' + JSON.stringify(left));
        want(!(await J(`return (window.__hbErrors || []).length`)), '没有报错：' + JSON.stringify(await J(`return window.__hbErrors`)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'custom-widget',
    desc: '受限声明式自定义卡片（HB-045）：新加的卡片画出示例（天数、进度条），只有白名单里的标签和样式；写进去的 HTML、事件、javascript: 链接、__proto__ 都不起作用；编辑面板里 JSON 写错时卡片指出哪一行、改对后只重画这张卡片并存下；用到时间的每秒更新、不用的不重画；隐私模式藏起来；导入有问题的卡片先提示；浅色深色对比度和名称；没有报错',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const put = (id, spec) => J(`const n = locate('${id}').n; n.spec = ${JSON.stringify(spec)}; save(); await render(); await new Promise(r => setTimeout(r, 200)); return 1`);
        const box = (id) => `document.querySelector('#page .node[data-id="${id}"] .wg')`;
        const ALLOWED = ['DIV', 'SPAN', 'A', 'HR', 'I', 'B', 'UL', 'LI', 'SMALL'];
        const audit = (id) => J(`const w = ${box(id)}; const all = [...w.querySelectorAll('*')];
          return { tags: [...new Set(all.map(x => x.tagName))].filter(t => !${JSON.stringify(ALLOWED)}.includes(t)),
            attrs: [...new Set(all.flatMap(x => [...x.attributes].map(a => a.name)))].filter(n => !['class', 'style', 'href', 'rel', 'title', 'role', 'aria-valuenow', 'aria-valuemin', 'aria-valuemax', 'aria-label', 'aria-hidden'].includes(n)),
            styles: [...new Set(all.flatMap(x => [...x.style]))].filter(p => !['gap', 'row-gap', 'column-gap', 'height', 'width', '-webkit-line-clamp'].includes(p)),
            hrefs: [...w.querySelectorAll('a')].map(x => x.getAttribute('href')) }`);
        // A. 新加的卡片：示例内容
        await J(`const w = mk('widget'); w.id = 'WG1'; const w2 = mk('widget'); w2.id = 'WG2'; root.kids.splice(2, 0, w, w2); save(); await render(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const demo = await J(`const w = ${box('WG1')}; const t = new Date(); const d = Math.round((new Date(2027, 1, 6) - new Date(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5);
          return { big: w.querySelector('.wg-big')?.textContent, want: String(d), bar: w.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'), txt: w.textContent, card: w.closest('.node').classList.contains('boxed') }`);
        want(demo.big === demo.want && demo.bar === '42' && /读书 5 \/ 12 本/.test(demo.txt) && demo.card, '新加的卡片画出示例：' + JSON.stringify(demo));
        const a0 = await audit('WG1');
        want(!a0.tags.length && !a0.attrs.length && !a0.styles.length, '示例只有白名单里的标签、属性、样式：' + JSON.stringify(a0));
        // B. 写进去的 HTML、事件、javascript: 链接都不起作用
        await put('WG1', JSON.stringify({ data: { u: 'javascript:window.__pwn=1', h: '<img src=x onerror="window.__pwn=2">' }, view: { col: [
          { text: '<img src=x onerror="window.__pwn=3"><script>window.__pwn=4</script>' }, { icon: '<svg onload="window.__pwn=5">' }, { text: '{{ data.h }}' },
          { link: '{{ data.u }}', label: '<b>bad</b>' }, { link: 'https://example.com/ok', label: 'OK' }] } }));
        await J(`await new Promise(r => setTimeout(r, 500)); return 1`);
        const xs = await audit('WG1');
        const pwn = await J(`return window.__pwn ?? null`);
        const shown = await J(`return ${box('WG1')}.textContent`);
        want(pwn === null && !xs.tags.length && !xs.attrs.length && JSON.stringify(xs.hrefs) === '["https://example.com/ok"]' && shown.includes('<img src=x') && shown.includes('<b>bad</b>'),
          '写进去的 HTML 当文字显示、事件不执行、javascript: 不成链接：' + JSON.stringify([pwn, xs, shown.slice(0, 80)]));
        const rel = await J(`return ${box('WG1')}.querySelector('a').rel`);
        want(rel === 'noopener noreferrer', '链接带 noopener noreferrer：' + rel);
        // C. __proto__、constructor：报错，不污染
        await put('WG1', '{"data": {"__proto__": {"polluted": 1}}, "view": {"text": "{{ data.polluted }}"}}');
        const pr = await J(`return { err: !!${box('WG1')}.querySelector('.wg-err'), txt: ${box('WG1')}.textContent, pol: ({}).polluted ?? null }`);
        want(pr.err && /data/.test(pr.txt) && pr.pol === null, '数据里的 __proto__ 报错、不污染：' + JSON.stringify(pr));
        await put('WG1', '{"view": {"text": "{{ data.constructor.constructor }}"}}');
        want(/不能用这个名字：constructor/.test(await J(`return ${box('WG1')}.textContent`)), '表达式里的 constructor 报错');
        // D. 编辑面板：JSON 写错时指出哪一行，改对后只重画这张卡片并存下
        await J(`setEditing(true); await new Promise(r => setTimeout(r, 300)); select('WG1'); await new Promise(r => setTimeout(r, 400)); return 1`);
        const hasTa = await J(`const t = document.querySelector('#side textarea.mono'); return !!t && t.closest('.f')?.dataset.k === 'spec'`);
        want(hasTa, '编辑面板有等宽的 JSON 输入框');
        const typeSpec = (v) => J(`const t = document.querySelector('#side textarea.mono'); t.value = ${JSON.stringify(v)}; t.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        await typeSpec('{\n  "view": {\n    "text": "hi",\n  }\n}');
        const bad = await J(`return ${box('WG1')}.textContent`);
        want(/第 4 行/.test(bad) && /卡片内容有问题/.test(bad), 'JSON 写错时指出哪一行：' + bad);
        await J(`for (const x of document.querySelectorAll('#page .node')) x.__m = 1; return 1`);
        await typeSpec('{ "data": { "n": 3 }, "view": { "big": "{{ data.n * 2 }} OK-EDIT" } }');
        const ed = await J(`return { txt: ${box('WG1')}.textContent, fresh: [...document.querySelectorAll('#page .node')].filter(x => !x.__m).map(x => x.dataset.id), sel: document.querySelector('#page .node[data-id=WG1]').classList.contains('sel') }`);
        await J(`flushSave(); return 1`);
        const saved = await J(`return JSON.stringify(__hbMock.local.layout.root).includes('OK-EDIT')`);
        want(ed.txt === '6 OK-EDIT' && JSON.stringify(ed.fresh) === '["WG1"]' && ed.sel && saved, '改对后只重画这张卡片、还选中、存下：' + JSON.stringify([ed, saved]));
        await J(`setEditing(false); await new Promise(r => setTimeout(r, 300)); return 1`);
        // E. 用到时间的每秒更新，不用的不重画
        await put('WG1', `{ "view": { "text": "{{ now | date:'ss' }}" } }`);
        await put('WG2', '{ "view": { "text": "STATIC" } }');
        await put('WG2', `{ "view": { "text": "{{ now | date:'YYYY' }} STATIC" } }`); // 用到时间、但结果一分钟内不变
        await J(`${box('WG2')}.firstChild.__m = 1; return 1`);
        const s1 = await J(`return ${box('WG1')}.textContent`);
        await J(`await new Promise(r => setTimeout(r, 2300)); return 1`);
        const s2 = await J(`return ${box('WG1')}.textContent`);
        const same = await J(`return !!${box('WG2')}.firstChild.__m`);
        want(/^\d\d$/.test(s1) && s1 !== s2 && same, '用到时间的每秒更新、不用的不重画：' + JSON.stringify([s1, s2, same]));
        // F. 隐私模式藏起来
        await put('WG2', '{ "data": { "x": "SECRET-WIDGET" }, "view": { "text": "{{ data.x }}" } }');
        await J(`privacy = HBPrivacy.clean({ on: true }); privApply(); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(!(await J(`return document.body.outerHTML.includes('SECRET-WIDGET')`)), '隐私模式下卡片内容藏起来');
        await J(`privacy = HBPrivacy.clean({ on: false }); privApply(); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(await J(`return document.body.outerHTML.includes('SECRET-WIDGET')`), '退出隐私模式后显示');
        // G. 导入有问题的卡片：先提示
        const notes = await J(`const r = HBTpl.inspect({ app: 'Homebase', kind: 'component', tpl: 1, v: 1, node: { type: 'box', kids: [{ type: 'widget', spec: '{' }, { type: 'widget', spec: widgetDemo() }] } }, tplCtx()); return tplNotes(r)`);
        want(Array.isArray(notes) && notes.some(t => /1 张自定义卡片的内容有问题/.test(t)), '导入有问题的卡片先提示：' + JSON.stringify(notes));
        // H. 对比度和名称（浅色、深色）
        await J(`const n = locate('WG1').n; n.spec = widgetDemo(); save(); await render(); return 1`);
        await put('WG2', JSON.stringify({ data: { s: 0.8 }, view: { col: [{ row: [{ icon: '📊' }, { text: 'T', weight: 'bold', size: 'l' }, { text: 'm', tone: 'muted', size: 'xs' }] }, { link: 'https://example.com', label: 'L' },
          { text: 'g', tone: 'good' }, { text: 'w', tone: 'warn' }, { text: 'b', tone: 'bad' }, { text: 'a', tone: 'accent' }, { bar: 'data.s', label: 'x', tone: 'good' }, { hr: true }, { space: 8 }] } }));
        for (const mode of ['light', 'dark']) {
          await J(`page.mode = '${mode}'; applyPage(); await new Promise(r => setTimeout(r, 500)); return 1`);
          const q = await J(`const ws = [...document.querySelectorAll('#page .node[data-type=widget]')]; return { low: ws.flatMap(w => __hbA11y.lowContrast(w)), un: ws.flatMap(w => __hbA11y.unnamed(w)) }`);
          want(!q.low.length && !q.un.length, mode + ' 对比度和名称：' + JSON.stringify(q));
        }
        await J(`page.mode = 'light'; applyPage(); return 1`);
        want(!(await J(`return window.__hbErrors || []`)).length, '不该有报错：' + JSON.stringify(await J(`return window.__hbErrors || []`)));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'partial-render',
    desc: '局部渲染和异步占位（HB-044）：编辑面板改一个模块的设置只重画这个模块（别的元素不变）、选中框还在、存下；找不到旧元素、根节点、整页重画已经排上、局部重画中途又要整页重画时退回整页且不重复；同一层的模块一起画（两个慢模块不叠加）、顺序照旧；一直不返回的模块先放占位、别的照常；撤销；实例不泄漏',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      await a.front();
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const mark = () => J(`for (const x of document.querySelectorAll('#page .node')) x.__m = 1; return document.querySelectorAll('#page .node').length`);
        const fresh = () => J(`return [...document.querySelectorAll('#page .node')].filter(x => !x.__m).map(x => x.dataset.type)`);
        const find = (t) => `(() => { let x; walk(root, n => { if (!x && n.type === '${t}') x = n; }); return x; })()`;
        const wait = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        // 0. 有模块画得慢时：打开页面的搜索框自动获得焦点、加待办后焦点留在输入框（元素先画好、要等整页放上去）
        await J(`window.__lg0 = R.logo; R.logo = async (n) => { await new Promise(r => setTimeout(r, 300)); return window.__lg0(n); }; document.activeElement?.blur(); focusedOnce = false; await render(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return !!document.activeElement?.closest('.search')`), '打开时搜索框自动获得焦点（有模块画得慢时也一样）：' + await J(`return document.activeElement?.className || document.activeElement?.tagName`));
        await J(`const i = document.querySelector('#page .todo-add'); i.focus(); i.value = 'FOCUS-TODO'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 900)); return 1`);
        const tf = await J(`return { added: document.querySelector('#page .node[data-type=todo]').textContent.includes('FOCUS-TODO'), focus: document.activeElement?.className }`);
        want(tf.added && tf.focus === 'todo-add', '加待办后焦点留在输入框（有模块画得慢时也一样）：' + JSON.stringify(tf));
        await J(`R.logo = window.__lg0; await render(); return 1`);
        await J(`setEditing(true); await new Promise(r => setTimeout(r, 300)); return 1`);
        // A. 改文字：只重画文字模块
        await J(`select(${find('text')}.id); await new Promise(r => setTimeout(r, 300)); return 1`);
        const total = await mark();
        await J(`const ta = document.querySelector('#side textarea'); ta.value = 'PARTIAL-1'; ta.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        let f = await fresh();
        want(JSON.stringify(f) === '["text"]', '改文字时只重画文字模块：' + JSON.stringify(f) + ' / ' + total);
        const ta = await J(`const t = document.querySelector('#page .node[data-type=text]'); return { txt: t.textContent, sel: t.classList.contains('sel'), tools: !!t.querySelector(':scope > .tools'), saved: JSON.stringify(__hbMock.local.layout.root).includes('PARTIAL-1') }`);
        await J(`flushSave(); return 1`);
        want(ta.txt.includes('PARTIAL-1') && ta.sel && ta.tools, '重画后内容对、选中框和工具条还在：' + JSON.stringify(ta));
        want(await J(`return JSON.stringify(__hbMock.local.layout.root).includes('PARTIAL-1')`), '改动存下了');
        // B. 改对齐（按钮）：只重画时钟
        await J(`select(${find('clock')}.id); await new Promise(r => setTimeout(r, 300)); return 1`);
        await mark();
        await J(`[...document.querySelectorAll('#side .seg button')].find(x => x.textContent === '右').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        f = await fresh();
        want(JSON.stringify(f) === '["clock"]' && await J(`return document.querySelector('#page .node[data-type=clock]').classList.contains('al-right')`), '改对齐时只重画时钟，并且换成靠右：' + JSON.stringify(f));
        // B2. 锁定的模块局部重画后还是锁定的样子（没有拖动手柄）
        await J(`setLock(${find('clock')}.id, true); await new Promise(r => setTimeout(r, 300)); select(${find('clock')}.id); await new Promise(r => setTimeout(r, 300));
          [...document.querySelectorAll('#side .seg button')].find(x => x.textContent === '中').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const lk = await J(`const c = document.querySelector('#page .node[data-type=clock]'); return { lkb: !!c.querySelector(':scope > .lkb, :scope > .tools .lkb, .lkb'), handle: !!c.querySelector(':scope > .handle'), al: c.classList.contains('al-center') }`);
        want(lk.lkb && lk.al, '锁定的模块局部重画后还是锁定的样子：' + JSON.stringify(lk));
        await J(`setLock(${find('clock')}.id, false); await new Promise(r => setTimeout(r, 300)); return 1`);
        // C. 退回整页：找不到旧元素（没打开的分页里）、根节点、整页重画已经排上
        const hiddenId = await J(`const t = ${find('tabs')}; const p = t.kids[1]; let x; walk(p, n => { if (!x && n !== p && !n.kids) x = n; }); return x && x.id`);
        want(!!hiddenId && !(await J(`return !!document.querySelector('#page .node[data-id="${hiddenId}"]')`)), '（前提）第 2 页里的模块不在页面上');
        for (const [why, js] of [['没打开的分页里', `renderNodeSoon('${hiddenId}')`], ['根节点', `renderNodeSoon('root')`], ['整页重画已经排上', `renderSoon(); renderNodeSoon(${find('text')}.id)`]]) {
          await mark(); await J(`${js}; await new Promise(r => setTimeout(r, 400)); return 1`);
          const n = (await fresh()).length;
          want(n === await J(`return document.querySelectorAll('#page .node').length`), why + '：要整页重画（' + n + '）');
        }
        // D. 局部重画中途又要整页重画：之后整页重画一次，不重复
        await J(`window.__lg = R.logo; R.logo = async (n) => { await new Promise(r => setTimeout(r, 300)); return window.__lg(n); }; return 1`);
        await mark();
        await J(`renderNodeSoon(${find('logo')}.id); await new Promise(r => setTimeout(r, 80)); render(); await new Promise(r => setTimeout(r, 1000)); return 1`);
        const dup = await J(`return { logo: document.querySelectorAll('#page .node[data-type=logo]').length, ids: (() => { const s = [...document.querySelectorAll('#page .node')].map(x => x.dataset.id); return s.length - new Set(s).size; })() }`);
        const fr = (await fresh()).length;
        want(dup.logo === 1 && dup.ids === 0 && fr === await J(`return document.querySelectorAll('#page .node').length`), '局部重画中途要整页重画：之后整页重画一次、没有重复：' + JSON.stringify([dup, fr]));
        // D2. 整页重画过以后，改设置照样只重画那个模块
        await J(`R.logo = window.__lg; select(${find('text')}.id); await new Promise(r => setTimeout(r, 300)); return 1`);
        await mark();
        await J(`const ta = document.querySelector('#side textarea'); ta.value = 'PARTIAL-2'; ta.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        f = await fresh();
        want(JSON.stringify(f) === '["text"]', '整页重画过以后，改文字还是只重画文字模块：' + JSON.stringify(f));
        // D3. 整页重画到一半时改了设置：最后显示的是新的（不被画到一半的旧结果盖掉）
        await J(`R.logo = async (n) => { await new Promise(r => setTimeout(r, 400)); return window.__lg(n); }; render(); await new Promise(r => setTimeout(r, 60));
          ${find('text')}.text = 'PARTIAL-3'; save(); renderNodeSoon(${find('text')}.id); await new Promise(r => setTimeout(r, 1200)); R.logo = window.__lg; return 1`);
        want(/PARTIAL-3/.test(await J(`return document.querySelector('#page .node[data-type=text]').textContent`)), '整页重画到一半时改的设置，最后要显示出来');
        // D4. 页面最上面的模块：局部重画后工具条照样放到模块下面（不被顶出页面，也不盖住模块里的按钮）
        const top = await J(`const b = ${find('bmbar')}; select(b.id); await new Promise(r => setTimeout(r, 300)); renderNodeSoon(b.id); await new Promise(r => setTimeout(r, 400));
          const e = document.querySelector('#page .node[data-id="' + b.id + '"]'); const tl = e.querySelector(':scope > .tools'), r = tl.getBoundingClientRect(); return { top: e.getBoundingClientRect().top, below: tl.classList.contains('below'), seen: r.top >= 0 && r.bottom <= innerHeight }`);
        want(top.top < 72 && top.below && top.seen, '最上面的模块局部重画后工具条放在下面、看得到：' + JSON.stringify(top));
        // E. 同一层一起画：两个各慢 400 ms 的模块不叠加；顺序照旧
        await J(`R.logo = async (n) => { await new Promise(r => setTimeout(r, 400)); return window.__lg(n); }; window.__lq = R.quote; R.quote = async (n) => { await new Promise(r => setTimeout(r, 400)); return window.__lq(n); }; return 1`);
        const tm = await J(`const t = performance.now(); await render(); return Math.round(performance.now() - t)`);
        want(tm < 700, '两个慢模块一起等，不叠加：' + tm + ' ms');
        const order = await J(`return { dom: [...document.querySelectorAll('#page > .node > .node')].map(x => x.dataset.id), want: root.kids.filter(k => !(k.lay.hide && !editing)).map(k => k.id) }`);
        want(JSON.stringify(order.dom) === JSON.stringify(order.want), '画出来的顺序和布局里的一样：' + JSON.stringify(order));
        // E2. 一个模块整个画不出来（不只是内容出错）：它的位置显示原因，别的照常
        await J(`window.__ap = applyLay; applyLay = (w, n, par) => { if (n.type === 'countdown') throw new Error('LAY-BOOM'); return window.__ap(w, n, par); }; await render(); applyLay = window.__ap; return 1`);
        const bk = await J(`return { cd: document.querySelector('#page .node[data-type=countdown]')?.textContent || '', clock: !!document.querySelector('#page .node[data-type=clock] .clock'), n: document.querySelectorAll('#page .node').length }`);
        want(/LAY-BOOM/.test(bk.cd) && bk.clock && bk.n > 10, '一个模块画不出来时只影响它自己：' + JSON.stringify(bk));
        await J(`await render(); return 1`);
        // F. 一直不返回的模块：先放占位，别的照常，整页不等它
        await J(`R.quote = () => new Promise(() => {}); return 1`);
        const tm2 = await J(`const t = performance.now(); await render(); return Math.round(performance.now() - t)`);
        const ph = await J(`return { q: document.querySelector('#page .node[data-type=quote]')?.textContent, clock: !!document.querySelector('#page .node[data-type=clock] .clock') }`);
        want(tm2 < 1200 && /正在加载/.test(ph.q || '') && ph.clock, '一直不返回的模块先放占位，别的照常：' + JSON.stringify([tm2, ph]));
        await J(`R.logo = window.__lg; R.quote = window.__lq; await render(); return 1`);
        // G. 撤销：回到改之前的文字
        const undone = await J(`for (let i = 0; i < 10; i++) { if (!/PARTIAL-/.test(document.querySelector('#page .node[data-type=text]').textContent)) return i; undo(); await new Promise(r => setTimeout(r, 300)); } return -1`);
        want(undone > 0, '撤销几步后文字回到改之前：' + undone);
        // H. 实例不泄漏
        await J(`setEditing(false); await new Promise(r => setTimeout(r, 1300)); return 1`);
        const c = await J(`return { st: HBModules.stats().byType, clock: document.querySelectorAll('.node[data-type=clock]').length, text: document.querySelectorAll('.node[data-type=text]').length }`);
        want(c.st.clock === c.clock && c.st.text === c.text, '局部重画后实例数和页面上的一样：' + JSON.stringify(c));
        want(!(await J(`return window.__hbErrors || []`)).length, '不该有报错');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'module-registry',
    desc: '模块注册表和生命周期（HB-043）：时钟、文字、新闻走注册表，说明和 TYPES 一致、所有模块的字段都有默认值；时钟每秒更新；重画、换分页后旧实例清理、不泄漏，新的照常更新；新闻结果回来前页面重画：不往旧元素里写；时钟出错不影响别的模块；编辑时改设置照常生效；英文',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const seed = typical();
      const { page: a } = await openHomebase(b, origin, { seed });
      await a.front(); // 后台标签页的定时器会被放慢：要看每秒更新，得放在前台
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify((await (async () => { ${js} })()) ?? null))()`));
        const sleep = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        // 等秒数变化：最多 5 秒（机器忙或屏幕关了时定时器会被推迟，只要会变就算对）
        const secChanges = (sel) => J(`const q = () => document.querySelector(${JSON.stringify(sel)})?.dataset.v; const a0 = q(); const t = Date.now();
          while (Date.now() - t < 5000) { await new Promise(r => setTimeout(r, 200)); const v = q(); if (a0 && v && v !== a0) return [a0, v]; } return [a0, q() ?? null, 'unchanged']`);
        const counts = `({ st: HBModules.stats().byType, dom: { clock: document.querySelectorAll('.node[data-type=clock]').length, text: document.querySelectorAll('.node[data-type=text]').length, rss: document.querySelectorAll('.node[data-type=rss]').length } })`;
        // A. 注册了哪些、和 TYPES 一致、所有模块的说明都合格
        const reg = await J(`return { types: HBModules.types(), same: HBModules.types().every(t => TYPES[t] === HBModules.get(t) && typeof R[t] === 'function'),
          bad: Object.entries(TYPES).filter(([t, T]) => !T.container).map(([t, T]) => [t, HBModules.check(t, { render: () => 0, ...T })]).filter(([, e]) => e.length) }`);
        want(JSON.stringify(reg.types) === '["clock","text","widget","data","rss","reading","project","timer","habit"]' && reg.same, '注册表里应该是时钟、文字、自定义卡片、数据卡、新闻、阅读台、项目卡、专注计时，和 TYPES / R 一致：' + JSON.stringify(reg.types));
        want(!reg.bad.length, '所有模块的说明都要合格（字段有默认值、类型认识）：' + JSON.stringify(reg.bad));
        // B. 实例数和页面上的一样；时钟每秒更新
        let c = await J(`return ${counts}`);
        want(c.st.clock === c.dom.clock && c.st.text === c.dom.text && c.st.rss === c.dom.rss && c.dom.clock >= 2, '实例数和页面上的模块数一样：' + JSON.stringify(c));
        const t1 = await J(`return [...document.querySelectorAll('.node[data-type=clock] .clock')].map(x => x.textContent)`);
        const now = await J(`const d = new Date(); return [d.getHours(), d.getMinutes()]`);
        const mm = [now[1], (now[1] + 59) % 60].map(m => String(m).padStart(2, '0')); // 正好跨过整分钟时也算对
        want(t1.length && t1.every(x => mm.some(m => x.includes(m))), '时钟显示现在的时间：' + JSON.stringify([t1, now]));
        await J(`walk(root, n => { if (n.type === 'clock') n.seconds = true; }); render(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const sc = await secChanges('.node[data-type=clock] [data-p=s]');
        want(sc.length === 2, '显示秒时每秒更新：' + JSON.stringify(sc));
        // B2. 别的模块画得慢（整页 1.5 秒后才放上去）：先画好的时钟不能在放上去之前被清理掉
        await J(`window.__lg = R.logo; R.logo = async (n) => { await new Promise(r => setTimeout(r, 1500)); return window.__lg(n); }; await render(); R.logo = window.__lg; await new Promise(r => setTimeout(r, 300)); return 1`);
        const sb = await secChanges('.node[data-type=clock] [data-p=s]');
        c = await J(`return ${counts}`);
        want(sb.length === 2 && c.st.clock === c.dom.clock, '整页画得慢时时钟照常更新：' + JSON.stringify([sb, c]));
        // C. 重画 5 次：旧的清理、不泄漏
        const d0 = await J(`return HBModules.stats().disposed`);
        await J(`for (let i = 0; i < 5; i++) { render(); await new Promise(r => setTimeout(r, 150)); } await new Promise(r => setTimeout(r, 1200)); return 1`);
        c = await J(`return ${counts}`);
        const d1 = await J(`return HBModules.stats().disposed`);
        want(c.st.clock === c.dom.clock && c.st.text === c.dom.text && c.st.rss === c.dom.rss, '重画后实例数还是和页面上的一样（不泄漏）：' + JSON.stringify(c));
        want(d1 - d0 >= 5 * (c.dom.clock + c.dom.text + c.dom.rss), '重画后旧实例要清理：' + (d1 - d0));
        // D. 换分页：分页里的时钟清理，换回来后新的照常更新
        const tabClock = await J(`return !!document.querySelector('.tabset .node[data-type=clock]')`);
        want(tabClock, '（前提）分页第 1 页里有时钟');
        await J(`[...document.querySelectorAll('.tabset .tabbar button')][1].click(); await new Promise(r => setTimeout(r, 1300)); return 1`);
        c = await J(`return ${counts}`);
        want(c.st.clock === c.dom.clock, '换到第 2 页后分页里的时钟清理掉：' + JSON.stringify(c));
        await J(`[...document.querySelectorAll('.tabset .tabbar button')][0].click(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const ts = await secChanges('.tabset .node[data-type=clock] [data-p=s]');
        want(ts.length === 2, '换回第 1 页后分页里的时钟照常更新：' + JSON.stringify(ts));
        // E. 新闻：结果回来前页面重画，不往旧元素里写
        await J(`window.__rg = rssGet; rssGet = (u) => new Promise(r => setTimeout(() => r({ src: 'late', items: [{ t: 'LATE-ITEM', u: 'https://feeds.example.com/x', d: Date.now() }] }), 900)); render(); await new Promise(r => setTimeout(r, 300)); window.__old = document.querySelector('.rss-list'); render(); await new Promise(r => setTimeout(r, 1400)); return 1`);
        const rs = await J(`return { old: window.__old.textContent, cur: document.querySelector('.rss-list')?.textContent, conn: window.__old.isConnected }`);
        want(!rs.conn && !rs.old.includes('LATE-ITEM') && /LATE-ITEM/.test(rs.cur || ''), '新闻结果回来时：旧元素不写，新的照常显示：' + JSON.stringify(rs));
        await J(`rssGet = window.__rg; return 1`);
        // F. 时钟的 update 出错：别的模块照常（世界时钟用的是旧的每秒更新），页面不报错
        await J(`window.__cu = HBModules.get('clock').update; HBModules.get('clock').update = () => { throw new Error('boom'); }; const w = console.warn; console.warn = () => {}; window.__w = w; return 1`);
        const w1 = await J(`return document.querySelector('.node[data-type=worldclock]')?.textContent`);
        await sleep(3500);
        const st = await J(`return HBModules.stats().updateErrors`);
        await J(`HBModules.get('clock').update = window.__cu; console.warn = window.__w; render(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        want(st >= 3, '时钟出错要记下：' + st);
        want((await secChanges('.node[data-type=clock] [data-p=s]')).length === 2, '修好后重画，时钟照常更新');
        want(typeof w1 === 'string', '（前提）有世界时钟');
        // G. 编辑时改设置：文字和时钟
        await J(`setEditing(true); const n = (function f(x) { if (x.type === 'text') return x; for (const k of x.kids || []) { const r = f(k); if (r) return r; } })(root); select(n.id); await new Promise(r => setTimeout(r, 300));
          const ta = document.querySelector('#side textarea'); ta.value = 'REGISTRY-TEXT'; ta.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(/REGISTRY-TEXT/.test(await J(`return document.querySelector('.node[data-type=text]').textContent`)), '编辑面板改文字照常生效');
        await J(`setEditing(false); return 1`);
        want(!(await J(`return window.__hbErrors || []`)).length, '不该有报错：' + JSON.stringify(await J(`return window.__hbErrors || []`)));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'named-versions',
    desc: '命名版本和版本历史（HB-041）：起名字存一份（空名字不存）；列表分「命名的版本」「自动保存」，只列这个空间的；恢复前先比较、列出会变什么（会换掉的内容标出来）、取消不改；勾选后把现在的样子另存为命名版本，恢复后能撤销；和现在一样时说明；改名（空名字不改）、删除和撤销删除；自动保存再多也挤不掉命名的；命名满 20 份时说明；以前的快照照常列出；命令面板；对比度和无名控件',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const seed = typical();
      const old = (at, reason, space) => ({ at, reason, ...(space ? { space } : {}), layout: { v: 4, page: structuredClone(seed.local.layout.page), root: { id: 'root', type: 'box', kids: [{ id: 'o' + at, type: 'note', text: 'old ' + at }] } } });
      seed.local.layoutSnapshots = [old(1000, 'preset'), old(2000, 'preset', 'other'), { ...old(3000, 'named', 'other'), name: 'OTHER-SPACE' }, { ...old(4000, 'named', 'gone'), name: 'GONE-SPACE' }, old(5000, 'preset', 'gone')];
      seed.local.spaces = { v: 1, active: 'default', list: [{ id: 'default', name: '', at: 0 }, { id: 'other', name: 'Other', at: 1, archived: true }], data: { other: { v: 4, page: structuredClone(seed.local.layout.page), root: { id: 'root', type: 'box', kids: [] } } } };
      const { page: a } = await openHomebase(b, origin, { seed });
      try {
        const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
        const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
        const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`;
        const snaps = `(__hbMock.local.layoutSnapshots || [])`;
        const open = () => J(`openSnapshots(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const rows = () => J(`return [...document.querySelectorAll('#snapList li')].map(li => (li.className || '-') + ':' + li.textContent)`);
        const sleep = (ms) => J(`await new Promise(r => setTimeout(r, ${ms})); return 1`);
        // A. 空名字不存；以前的快照照常列出；别的空间的不列
        await open();
        let r = await rows();
        want(r.some(x => x.includes('自动保存')) && r.some(x => x.includes('套用模板之前')), '以前的快照照常列在「自动保存」里：' + JSON.stringify(r));
        want(!r.some(x => /OTHER-SPACE|old 2000/.test(x)), '别的（还在的）空间的版本不该列出来：' + JSON.stringify(r));
        const oi = r.findIndex(x => x.includes('已删除空间的版本'));
        want(oi > 0 && r.slice(oi).some(x => x.includes('GONE-SPACE')) && r.slice(oi).some(x => x.includes('套用模板之前')), '已删除空间的版本列在默认空间最后：' + JSON.stringify(r));
        // 已删除空间的自动版本也能删
        await J(`document.querySelector('#snapList li[data-at="5000"]').querySelectorAll('button')[1].click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(!(await J(`return ${snaps}.some(s => s.at === 5000)`)), '已删除空间的版本能删除');
        const n0 = await J(`return ${snaps}.length`);
        await J(`document.querySelector('#snapName').value = '   '; document.querySelector('.snap-new').requestSubmit(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return ${snaps}.length`) === n0 && /先起个名字/.test(await J(`return ${toasts}`)), '空名字不该存，要提示');
        // B. 起名字存一份
        const orig = await J(`return JSON.stringify(root)`);
        await J(`document.querySelector('#snapName').value = '  发布 \\n 之前 '; document.querySelector('.snap-new').requestSubmit(); await new Promise(r => setTimeout(r, 500)); return 1`);
        const named = await J(`return ${snaps}.filter(s => s.name)`);
        want(await J(`return ${snaps}.filter(s => s.space === 'gone').length`) === 1 && await J(`return ${snaps}.filter(s => s.space === 'other').length`) === 2, '存版本时不删别的空间的版本：' + JSON.stringify(await J(`return ${snaps}.map(s => s.space || '-')`)));
        const mine = named.find(s => s.name === '发布 之前');
        want(mine && (mine.space || 'default') === 'default' && JSON.stringify(mine.layout.root) === orig, '存下的命名版本：' + JSON.stringify(named.map(s => [s.name, s.space])));
        want(/已存为版本「发布 之前」/.test(await J(`return ${toasts}`)), '存好要提示');
        r = await rows();
        want(r[0] && r[0].includes('命名的版本') && r[1] && r[1].startsWith('named:') && r[1].includes('发布 之前'), '命名的版本列在最前：' + JSON.stringify(r.slice(0, 3)));
        want(await J(`return document.querySelector('#snapName').value`) === '', '存好后清空输入框');
        // C. 改了以后恢复：先比较，取消不改
        await J(`walk(root, n => { if (n.type === 'note') n.text = 'CHANGED-NOTE'; }); root.kids = root.kids.filter(n => n.type !== 'todo'); save(); flushSave(); render(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const changed = await J(`return JSON.stringify(root)`);
        await open();
        await J(`[...document.querySelectorAll('#snapList li.named')].find(li => li.textContent.includes('发布 之前')).querySelector('button').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const dlg = await J(`const c = ${card}; return c && { t: c.textContent, items: [...c.querySelectorAll('.imp-changes li')].map(li => (li.className || '-') + ':' + li.textContent), focus: document.activeElement?.textContent, keep: !!c.querySelector('#snapKeep'), low: __hbA11y.lowContrast(c), un: __hbA11y.unnamed(c) }`);
        want(dlg && /恢复后/.test(dlg.t) && dlg.items.some(x => /模块/.test(x)) && dlg.items.some(x => x.startsWith('warn:') && /自己写的内容/.test(x)), '恢复前要列出会变什么：' + JSON.stringify(dlg && dlg.items));
        want(dlg && dlg.keep && dlg.focus === '恢复' && !dlg.low.length && !dlg.un.length, '比较对话框：' + JSON.stringify(dlg && [dlg.keep, dlg.focus, dlg.low, dlg.un]));
        await J(`[...${card}.querySelectorAll('button')].find(x => x.textContent === '取消').click(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return JSON.stringify(root)`) === changed, '取消后不该改');
        // D. 勾选另存后恢复；能撤销
        const n1 = await J(`return ${snaps}.length`);
        await J(`[...document.querySelectorAll('#snapList li.named')].find(li => li.textContent.includes('发布 之前')).querySelector('button').click(); await new Promise(r => setTimeout(r, 400));
          ${card}.querySelector('#snapKeep').click(); ${card}.querySelector('button.primary').click(); await new Promise(r => setTimeout(r, 800)); return 1`);
        want(await J(`return JSON.stringify(root)`) === orig && await J(`return JSON.stringify(__hbMock.local.layout.root)`) === orig, '恢复后布局回到命名时的样子并保存');
        const after = await J(`return ${snaps}.map(s => [s.reason, s.name || '', JSON.stringify(s.layout.root)])`);
        const kept = after.find(x => x[1] === '恢复「发布 之前」之前');
        want(kept && kept[2] === changed, '勾选后要把恢复前的样子另存为命名版本：' + JSON.stringify(after.map(x => x.slice(0, 2))));
        want(after.some(x => x[0] === 'restore' && x[2] === changed) && after.length === n1 + 2, '恢复前照常自动存一份：' + JSON.stringify(after.map(x => x.slice(0, 2))));
        await J(`undo(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return JSON.stringify(root)`) === changed, '恢复后能撤销');
        // E. 和现在一样
        await open();
        await J(`[...document.querySelectorAll('#snapList li.named')].find(li => li.textContent.includes('恢复「发布 之前」之前')).querySelector('button').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const same = await J(`return ${card}.textContent`);
        want(/恢复不会改变什么/.test(same) && !/导入/.test(same), '和现在一样时要说明（说的是恢复，不是导入）：' + same);
        await J(`closeGroupDlg(); await new Promise(r => setTimeout(r, 300)); return 1`);
        // E2. 不勾选就不另存
        const nn = await J(`return ${snaps}.filter(s => s.name).length`);
        await J(`[...document.querySelectorAll('#snapList li:not(.named):not(.snap-h)')].find(li => li.textContent.includes('打开主页时')).querySelector('button').click(); await new Promise(r => setTimeout(r, 400));
          ${card}.querySelector('button.primary').click(); await new Promise(r => setTimeout(r, 800)); return 1`);
        want(await J(`return ${snaps}.filter(s => s.name).length`) === nn, '没勾选时不该另存命名版本');
        await J(`undo(); await new Promise(r => setTimeout(r, 300)); await open(); return 1`.replace('await open();', `openSnapshots(); await new Promise(r => setTimeout(r, 400));`));
        want(await J(`return JSON.stringify(root)`) === changed, '撤销后回到改过的样子');
        // F. 改名
        const atOf = await J(`return ${snaps}.find(s => s.name === '发布 之前').at`);
        await J(`document.querySelector('#snapList li[data-at="${atOf}"]').querySelectorAll('button')[1].click(); await new Promise(r => setTimeout(r, 300)); return 1`);
        await J(`const i = ${card}.querySelector('input'); i.value = '  '; ${card}.querySelector('button.primary').click(); await new Promise(r => setTimeout(r, 300)); return 1`);
        want(await J(`return ${snaps}.find(s => s.at === ${atOf}).name`) === '发布 之前' && await J(`return !!${card}`), '空名字不改，对话框还在');
        await J(`const i = ${card}.querySelector('input'); i.value = '新名字'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await J(`return ${snaps}.find(s => s.at === ${atOf}).name`) === '新名字' && await J(`return [...document.querySelectorAll('#snapList li.named')].some(li => li.textContent.includes('新名字'))`), '改名后存下并刷新列表');
        // G. 删除和撤销删除
        await J(`document.querySelector('#snapList li[data-at="${atOf}"]').querySelectorAll('button')[2].click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(!(await J(`return ${snaps}.some(s => s.at === ${atOf})`)) && !(await J(`return !!document.querySelector('#snapList li[data-at="${atOf}"]')`)), '删除后存储和列表里都没有');
        await J(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        // 撤销时那一份已经回来了（比如另一个标签页）：不重复
        await J(`document.querySelector('#snapList li[data-at="${atOf}"]').querySelectorAll('button')[2].click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        await J(`const { layoutSnapshots: L } = await chrome.storage.local.get('layoutSnapshots'); window.__back = L; return 1`);
        await J(`const L = window.__back; L.push({ ...L[L.length - 1], at: ${atOf}, reason: 'named', name: '新名字' }); L.sort((a, b) => a.at - b.at); await chrome.storage.local.set({ layoutSnapshots: L });
          [...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await J(`return ${snaps}.filter(s => s.at === ${atOf}).length`) === 1, '撤销删除时那一份已经回来了，不该重复');
        want(await J(`return ${snaps}.some(s => s.at === ${atOf} && s.name === '新名字')`) && await J(`return !!document.querySelector('#snapList li[data-at="${atOf}"]')`), '撤销删除后找回来');
        // H. 自动保存再多也挤不掉命名的；每个空间最多 10 份
        await J(`for (let i = 0; i < 14; i++) { walk(root, n => { if (n.type === 'note') n.text = 'auto ' + i; }); await takeSnapshot('preset'); } return 1`);
        const h = await J(`const L = ${snaps}; return { named: L.filter(s => s.name).map(s => s.name), mine: L.filter(s => !s.name && (s.space || 'default') === 'default').length, other: L.filter(s => s.space === 'other').length }`);
        want(h.named.includes('新名字') && h.named.includes('恢复「发布 之前」之前') && h.named.includes('OTHER-SPACE'), '命名的不会被挤掉：' + JSON.stringify(h.named));
        want(h.mine === 10 && h.other === 2, '自动保存每个空间最多 10 份，别的空间的不被挤掉：' + JSON.stringify(h));
        await J(`walk(root, n => { if (n.type === 'note') n.text = 'CHANGED-NOTE'; }); return 1`);
        // I. 命名满了
        await J(`const L = ${snaps}; for (let i = 0; L.filter(s => s.name).length < 20; i++) L.push({ ...L[L.length - 1], at: 9e12 + i, reason: 'named', name: 'fill ' + i }); await chrome.storage.local.set({ layoutSnapshots: L }); return 1`);
        await open();
        const n2 = await J(`return ${snaps}.length`);
        await J(`document.querySelector('#snapName').value = 'one more'; document.querySelector('.snap-new').requestSubmit(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await J(`return ${snaps}.length`) === n2 && /最多 20 份/.test(await J(`return ${toasts}`)), '命名满 20 份时不存，要说明：' + await J(`return ${toasts}`));
        // J. 命令面板
        await J(`setEditing(false); closeGroupDlg(); openPalette(); const i = document.querySelector('.pal-in'); i.value = '命名版本'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 300)); return 1`);
        const hit = await J(`return [...document.querySelectorAll('.pal [role=option]')].map(o => o.textContent).slice(0, 3)`);
        want(hit.some(x => x.includes('存为命名版本')), '命令面板能找到：' + JSON.stringify(hit));
        await J(`[...document.querySelectorAll('.pal [role=option]')].find(o => o.textContent.includes('存为命名版本')).click(); await new Promise(r => setTimeout(r, 500)); return 1`);
        want(await J(`return document.activeElement?.id`) === 'snapName', '命令打开后光标在名字输入框里');
        // K. 列表区对比度、无名控件
        const box = await J(`const c = document.querySelector('.snap-box'); return [...__hbA11y.lowContrast(c), ...__hbA11y.unnamed(c)]`);
        want(!box.length, '版本列表：' + JSON.stringify(box));
        want(!(await J(`return window.__hbErrors || []`)).length, '不该有报错');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'screenshot',
    desc: '布局截图分享（HB-040）：「更多」和命令面板里的「分享截图…」；生成的 PNG 尺寸对、不是空白；截图的源码里没有任何私人内容（不管隐私模式怎么设）、被藏的模块只有占位；截图时不联网；截完页面、数据、隐私模式设置都恢复；确认前不下载，下载的文件名对；只导出结构预览只写模块名字；复制图片（成功、失败）；取消什么都不做；藏不住时自查拦下、不给下载；对比度、无名控件；英文',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const seed = typical(), L = seed.local.layout;
      const walkS = (n, f) => { f(n); (n.kids || []).forEach(k => walkS(k, f)); };
      walkS(L.root, n => {
        if (n.type === 'note') n.text = 'SECRET-NOTE ' + n.id;
        if (n.type === 'todo') n.items = [{ id: 't1', text: 'SECRET-TODO', done: false }];
        if (n.type === 'shortcuts') { n.source = 'list'; n.links = [{ title: 'SECRET-SITE', url: 'https://secret.example.com/home?a=1&b=2' }]; }
        if (n.type === 'link') { n.text = 'SECRET-LINK'; n.url = 'https://secret.example.com/link'; }
        if (n.type === 'calendar') n.events = '12-25 SECRET-EVENT';
        if (n.type === 'countdown') n.title = 'SECRET-COUNT';
        if (n.type === 'text') n.text = 'SECRET-TEXT';
      });
      L.page.title = 'SECRET-TITLE';
      const LEAK = ['SECRET-', 'secret.example.com', 'Testville', 'news 第'];
      const { page: a } = await openHomebase(b, origin, { seed });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`;
      const ready = (ms = 8000) => J(`const t = Date.now(); while (Date.now() - t < ${ms}) { const c = ${card}; if (c && (c.querySelector('.shot-pv img') || c.querySelector('.shot-err'))) return true; await new Promise(r => setTimeout(r, 100)); } return false`);
      const shotInfo = () => J(`const s = lastShot; if (!s) return null; let bm = null; if (s.blob) { const im = await createImageBitmap(s.blob); const c = new OffscreenCanvas(im.width, im.height); const x = c.getContext('2d'); x.drawImage(im, 0, 0);
          const d = x.getImageData(0, 0, im.width, im.height).data, cols = new Set(); for (let i = 0; i < d.length; i += 4 * 997) cols.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2] + ',' + d[i + 3]); bm = { w: im.width, h: im.height, cols: cols.size, a0: d[3], aEnd: d[d.length - 1] }; }
        return { mode: s.mode, type: s.blob?.type, leaks: s.leaks, bm, w: s.w, h: s.h, found: ${JSON.stringify(LEAK)}.filter(x => s.markup.includes(x)), ph: (s.markup.match(/priv-ph/g) || []).length, clock: s.markup.includes('class="clock'), extra: ['id="side"', 'id="editBtn"', 'class="overlay', 'class="toast', ' href="', ' title="', 'srcset'].filter(x => s.markup.includes(x)), cw: document.documentElement.clientWidth, dpr: Math.min(2, Math.max(1, devicePixelRatio)) }`);
      try {
        await a.front(); await sleep2(1200);
        await a.eval(`(() => { window.__dl = []; HTMLAnchorElement.prototype.click = function () { if (this.download) window.__dl.push(this.download); }; return 1; })()`);
        const d0 = await a.eval(`JSON.stringify({ page, root })`);
        // A. 从「更多」打开
        a.external.length = 0;
        await J(`setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#sideBody button')].find(x => x.textContent === '分享截图…').click(); return 1`);
        want(await ready(), '截图对话框应该显示预览');
        want(!(await a.eval(`editing`)), '打开截图时退出编辑');
        await sleep2(400);
        const dlg = await J(`const c = ${card}; return { t: c.querySelector('h3').textContent, focus: document.activeElement?.textContent, u: __hbA11y.unnamed(c), l: __hbA11y.lowContrast(c), info: c.querySelector('.shot-pv .ghint')?.textContent, alt: c.querySelector('.shot-pv img')?.alt }`);
        want(dlg.t === '分享截图' && dlg.focus === '页面截图' && dlg.alt === '截图预览', '对话框：' + JSON.stringify(dlg));
        want(!dlg.u.length && !dlg.l.length, '对话框没有无名控件、对比度够：' + JSON.stringify([dlg.u, dlg.l]));
        let si = await shotInfo();
        want(si && si.mode === 'shot' && si.type === 'image/png' && !si.leaks.length, '截图生成：' + JSON.stringify(si && { mode: si.mode, type: si.type, leaks: si.leaks }));
        want(si && si.bm && si.bm.w === Math.round(si.cw * si.dpr) && si.bm.w === si.w && si.bm.cols > 3 && si.bm.a0 === 255, 'PNG 尺寸、不是空白：' + JSON.stringify(si && [si.bm, si.cw, si.dpr]));
        want(si && !si.found.length && si.ph >= 10, '截图里没有私人内容、有占位：' + JSON.stringify(si && [si.found, si.ph]));
        want(si && !si.extra.length, '截图里只有背景和页面，没有链接地址和提示文字：' + JSON.stringify(si && si.extra));
        want(/像素 · \d+ KB/.test(dlg.info || ''), '写明尺寸和大小：' + dlg.info);
        want(!a.external.length, '截图时不联网：' + JSON.stringify(a.external.slice(0, 4)));
        // B. 截完恢复
        want(await a.eval(`!privacy.on && !document.documentElement.classList.contains('shooting') && document.body.outerHTML.includes('SECRET-TODO')`), '截完页面恢复');
        want(await a.eval(`JSON.stringify({ page, root })`) === d0, '截图不改数据');
        want((await a.eval(`window.__dl.length`)) === 0, '确认前不该下载');
        // C. 只导出结构预览
        await a.eval(`[...${card}.querySelectorAll('.cat-seg button')].find(x => x.textContent === '只导出结构预览').click(), 1`); await sleep2(300);
        want(await ready(), '结构预览应该生成');
        si = await shotInfo();
        want(si.mode === 'preview' && !si.found.length && !si.clock && si.ph >= 15 && !si.leaks.length, '结构预览只写名字：' + JSON.stringify([si.mode, si.found, si.clock, si.ph]));
        want(await a.eval(`lastShot.markup.includes('>时钟<') && lastShot.markup.includes('>搜索框<')`), '结构预览里有模块名字');
        // D. 复制（成功、失败）
        await a.eval(`(() => { window.__clip = null; navigator.clipboard.write = async (items) => { window.__clip = items[0].types; }; return 1; })()`);
        await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '复制图片').click(), 1`); await sleep2(300);
        want(JSON.stringify(await a.eval(`window.__clip`)) === '["image/png"]' && /截图已复制/.test(await a.eval(toasts)), '复制图片：' + await a.eval(toasts));
        await a.eval(`(() => { navigator.clipboard.write = async () => { throw new Error('denied'); }; return 1; })()`);
        await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '复制图片').click(), 1`); await sleep2(300);
        want(/复制不了图片/.test(await a.eval(toasts)), '复制失败要提示：' + await a.eval(toasts));
        // E. 下载
        await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '下载 PNG').click(), 1`); await sleep2(400);
        const dl = JSON.parse(await a.eval(`JSON.stringify(window.__dl)`));
        want(dl.length === 1 && /^homebase-preview-\d{4}-\d\d-\d\d\.png$/.test(dl[0]) && !(await a.eval(`!!${card}`)) && /截图已下载/.test(await a.eval(toasts)), '下载：' + JSON.stringify(dl));
        // F. 命令面板；取消什么都不做
        const pal = await J(`openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = '截图'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 300)); const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); closePalette(); return rows`);
        want(pal.some(r => r.includes('分享截图…')), '命令面板里有「分享截图…」：' + JSON.stringify(pal));
        await a.eval(`shotDlg(), 1`); await ready();
        await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '取消').click(), 1`); await sleep2(400);
        want((await a.eval(`window.__dl.length`)) === 1 && !(await a.eval(`!!${card}`)), '取消不下载');
        // G. 隐私模式开着、只藏网站时：截图照样全藏；截完回到自己的设置
        await J(`privacy = HBPrivacy.clean({ on: true, hide: { content: false } }); privApply(); await new Promise(r => setTimeout(r, 500)); shotMode = 'shot'; shotDlg(); return 1`); await ready();
        si = await shotInfo();
        want(si.mode === 'shot' && !si.found.length, '自己的隐私模式不藏内容时，截图也要藏：' + JSON.stringify(si.found));
        await a.eval(`closeGroupDlg(), 1`); await sleep2(400);
        want(await a.eval(`privacy.on && privacy.hide.content === false && document.body.outerHTML.includes('SECRET-TODO') && !!document.querySelector('#privBar')`), '截完回到自己的隐私模式设置');
        await J(`setPrivacy(false, true); await new Promise(r => setTimeout(r, 400)); return 1`);
        // H. 藏不住时自查拦下
        await J(`shotMode = 'shot'; shotDlg(); return 1`); await ready();
        await J(`window.__hc = HBPrivacy.hideCat; HBPrivacy.hideCat = (n, c) => n && n.type === 'todo' ? '' : window.__hc(n, c); [...${card}.querySelectorAll('.cat-seg button')].find(x => x.textContent === '只导出结构预览').click(); await new Promise(r => setTimeout(r, 200)); return 1`); await ready();
        const blk = await J(`const c = ${card}; return { err: c.querySelector('.shot-err')?.textContent || '', dl: c.querySelector('.row .primary').disabled, cp: [...c.querySelectorAll('.row button')].find(x => x.textContent === '复制图片').disabled, leaks: lastShot?.leaks || [] }`);
        want(/没藏住的私人内容/.test(blk.err) && blk.dl && blk.cp && blk.leaks.includes('SECRET-TODO'), '藏不住时要拦下、不给下载：' + JSON.stringify(blk));
        await J(`HBPrivacy.hideCat = window.__hc; closeGroupDlg(); await new Promise(r => setTimeout(r, 400)); return 1`);
        // H2. 占位没起作用（模块里画出了别的东西，哪怕不是长文字）：也拦下
        await J(`window.__pp = privPh; privPh = (n, why) => n.type === 'countdown' ? el('div', {}, '42') : window.__pp(n, why); shotDlg(); return 1`); await ready();
        const blk2 = await J(`return { err: ${card}.querySelector('.shot-err')?.textContent || '', leaks: lastShot?.leaks || [] }`);
        want(/没藏住的私人内容/.test(blk2.err) && blk2.leaks.includes('module:countdown'), '被藏的模块里不是占位时要拦下：' + JSON.stringify(blk2));
        await J(`privPh = window.__pp; closeGroupDlg(); await new Promise(r => setTimeout(r, 400)); return 1`);
        want(await a.eval(`JSON.stringify({ page, root })`) === d0, '整个过程数据不变');
        // H3. 页面里的图片：扩展自己的转成 data:，外部的去掉；像素比 2
        await J(`window.__lg = R.logo; R.logo = () => el('div', {}, el('img', { src: 'icons/icon48.png', alt: '' }), el('img', { src: 'https://evil.example/x.png', alt: '' }));
          window.__dprD = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio'); Object.defineProperty(window, 'devicePixelRatio', { configurable: true, get: () => 2 }); shotMode = 'shot'; shotDlg(); return 1`); await ready();
        const im = await J(`return { ev: lastShot.markup.includes('evil.example'), own: lastShot.markup.includes('src="data:image/png;base64,'), path: lastShot.markup.includes('icons/icon48.png'), leaks: lastShot.leaks }`);
        want(!im.ev && im.own && !im.path, '图片：扩展自己的转成 data:，外部的去掉：' + JSON.stringify(im));
        si = await shotInfo();
        want(si.bm && si.bm.w === si.cw * 2 && si.bm.aEnd === 255, '像素比 2 时尺寸翻倍、画满整张：' + JSON.stringify(si.bm));
        await J(`R.logo = window.__lg; if (window.__dprD) Object.defineProperty(window, 'devicePixelRatio', window.__dprD); else delete window.devicePixelRatio; closeGroupDlg(); await new Promise(r => setTimeout(r, 400)); return 1`);
        // I. 深色、英文
        await J(`page.mode = 'dark'; applyPage(); shotMode = 'shot'; shotDlg(); return 1`); await ready();
        await sleep2(400);
        const dk = await J(`const c = ${card}; return [...__hbA11y.lowContrast(c), ...__hbA11y.unnamed(c)]`);
        want(!dk.length, '深色对话框：' + JSON.stringify(dk));
        await J(`closeGroupDlg(); page.mode = 'light'; page.lang = 'en'; save(); flushSave(); return 1`); await openHomebase(b, origin, { page: a }); await sleep2(1000);
        await a.eval(`shotDlg(), 1`); await ready();
        const en = await J(`const c = ${card}; return { t: c.querySelector('h3').textContent, segs: [...c.querySelectorAll('.cat-seg button')].map(x => x.textContent), info: c.querySelector('.shot-pv .ghint')?.textContent }`);
        want(en.t === 'Share a screenshot' && en.segs.join() === 'Page screenshot,Layout preview only' && /pixels/.test(en.info || ''), '英文：' + JSON.stringify(en));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'privacy',
    desc: '隐私 / 演示模式（HB-039）：快捷键一键进入；便签、待办、网站、书签、城市、订阅、日历、倒计时、自己的名言、标签页标题都换成占位，DOM 里找不到；天气、订阅、搜索建议、Google 图标不再联网；搜索框不列搜索记录；命令面板不列网站和书签；不能编辑；布局数据一点不变；重新打开时私人内容一次也没画出来；别的标签页跟着开关；底部标记可以退出，退出后一切照旧；可以只藏选中的类别；对比度、无名控件；英文',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const seed = typical(), L = seed.local.layout;
      const walkS = (n, f) => { f(n); (n.kids || []).forEach(k => walkS(k, f)); };
      walkS(L.root, n => {
        if (n.type === 'note') n.text = 'SECRET-NOTE ' + n.id;
        if (n.type === 'todo') n.items = [{ id: 't1', text: 'SECRET-TODO', done: false }];
        if (n.type === 'shortcuts') { n.source = 'list'; n.links = [{ title: 'SECRET-SITE', url: 'https://secret.example.com/home' }]; n.groups = [{ id: 'g1', title: 'SECRET-GROUP', links: [{ title: 'G', url: 'https://secret.example.com/g' }] }]; }
        if (n.type === 'link') { n.text = 'SECRET-LINK'; n.url = 'https://secret.example.com/link'; }
        if (n.type === 'calendar') n.events = '12-25 SECRET-EVENT';
        if (n.type === 'countdown') n.title = 'SECRET-COUNT';
        if (n.type === 'text') n.text = 'SECRET-TEXT';
        if (n.type === 'quote') { n.source = 'custom'; n.custom = 'SECRET-QUOTE — Me'; }
        if (n.type === 'rss') n.feeds = 'https://feeds.example.com/priv.xml';
      });
      L.page.title = 'SECRET-TITLE'; L.page.iconSrc = 'google'; L.page.bgType = 'image';
      seed.local.bgImage = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
      const bgImg = () => a.eval(`getComputedStyle(document.querySelector('#bg')).backgroundImage.includes('data:image')`);
      seed.local.searchHist = ['SECRET-SEARCH one', 'SECRET-SEARCH two'];
      seed.local.shelf = { v: 1, later: [], sessions: [{ id: 's1', name: 'SECRET-SESSION', space: 'default', at: 1, links: [{ title: 'S', url: 'https://secret.example.com/s' }] }] };
      const LEAK = ['SECRET-', 'secret.example.com', 'Testville', 'priv 第', 'feeds.example.com/priv'];
      const { page: a } = await openHomebase(b, origin, { seed });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const leaks = (p = a) => p.eval(`(() => { const h = document.body.outerHTML + ' ' + document.body.textContent + ' ' + document.title; return ${JSON.stringify(LEAK)}.filter(x => h.includes(x)); })()`);
      const data = () => a.eval(`JSON.stringify({ page, root })`);
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`;
      const key = (p = a) => p.eval(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '>', code: 'Period', shiftKey: true, ctrlKey: true, metaKey: true, bubbles: true })), 1`);
      try {
        await a.front(); await sleep2(1500);
        // A. 没开时都看得见（确认种子有效）
        const before = await leaks();
        want(['SECRET-', 'secret.example.com', 'Testville'].every(x => before.includes(x)), '没开隐私模式时应该看得见私人内容：' + JSON.stringify(before));
        want(await bgImg(), '没开时显示自己的背景图片');
        const d0 = await data(), st0 = await a.eval(`chrome.storage.local.get('layout').then(x => JSON.stringify(x.layout))`);
        // B. 快捷键进入
        a.external.length = 0;
        await key(); await sleep2(1500);
        want(await a.eval(`privacy.on`), '快捷键应该进入隐私模式');
        want(!(await leaks()).length, '隐私模式下 DOM 里不该有私人内容：' + JSON.stringify(await leaks()));
        want(!(await bgImg()), '隐私模式下不显示自己的背景图片');
        want(await a.eval(`document.title`) === '新标签页', '标签页标题换成默认：' + await a.eval(`document.title`));
        const ph = await J(`return [...document.querySelectorAll('.priv-ph')].map(x => x.textContent)`);
        want(ph.length >= 12 && ph.some(t => t === '便签 · 隐私模式下隐藏') && ph.some(t => t === '天气 · 隐私模式下隐藏'), '私人模块换成占位：' + JSON.stringify(ph));
        want(await a.eval(`document.querySelectorAll('.clock, .search').length >= 2`), '时钟、搜索框照常显示');
        want(await a.eval(`!!document.querySelector('#privBar') && document.querySelector('#privBar').textContent.includes('隐私模式')`), '底部要有「隐私模式」标记');
        want(/已进入隐私模式/.test(await a.eval(toasts)), '进入时提示：' + await a.eval(toasts));
        // C. 搜索框：不列搜索记录、不联网要建议
        await J(`const i = document.querySelector('.search input'); i.focus(); i.value = 'SEC'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 900)); return 1`);
        want(!(await leaks()).length, '搜索框不该列出搜索记录：' + JSON.stringify(await leaks()));
        await J(`const i = document.querySelector('.search input'); i.value = ''; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); return 1`);
        // D. 命令面板：不列网站、书签
        const pal = await J(`openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); const a1 = document.querySelector('.pal').textContent;
          i.value = 'SECRET'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 600)); const a2 = document.querySelector('.pal').textContent;
          i.value = '隐私'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 300)); const a3 = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent);
          i.value = 'Stack'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 800)); const a4 = document.querySelector('.pal').textContent; closePalette(); return { a1, a2, a3, a4 }`);
        want(!/SECRET-SITE|SECRET-LINK|SECRET-SESSION|SECRET-GROUP|secret\.example|正在搜索书签/.test(pal.a1 + pal.a2), '命令面板不该列出网站、会话、入口组，不搜书签：' + (pal.a1 + pal.a2).slice(0, 300));
        want(!/stackoverflow\.com|正在搜索书签/.test(pal.a4), '命令面板不该搜书签：' + pal.a4.slice(0, 200));
        want(pal.a3.some(t => t.includes('退出隐私模式')), '命令面板里有「退出隐私模式」：' + JSON.stringify(pal.a3));
        // E. 不联网
        want(!a.external.length, '隐私模式下不该联网（天气、订阅、搜索建议、图标）：' + JSON.stringify(a.external.slice(0, 5)));
        // F. 不能编辑
        await a.eval(`document.querySelectorAll('.toast').forEach(t => t.remove()); document.querySelector('#editBtn').click(); 1`); await sleep2(300);
        want(!(await a.eval(`editing`)) && /隐私模式下不能编辑/.test(await a.eval(toasts)), '隐私模式下不能编辑：' + await a.eval(toasts));
        // G. 数据一点不变
        want(await data() === d0, '布局数据不该变');
        want(await a.eval(`chrome.storage.local.get('layout').then(x => JSON.stringify(x.layout))`) === st0, '存储里的布局不该变');
        // H. 重新打开：私人内容一次也没画出来
        await a.addInit(`(() => { window.__leak = []; const L = ${JSON.stringify(LEAK)}; const chk = (s) => { if (s) for (const x of L) if (s.includes(x) && !window.__leak.includes(x)) window.__leak.push(x); };
          new MutationObserver(ms => { for (const m of ms) { if (m.type === 'characterData') chk(m.target.data); else if (m.type === 'attributes') chk(m.target.getAttribute?.(m.attributeName)); else for (const n of m.addedNodes) chk(n.outerHTML || n.textContent); } chk(document.title); })
            .observe(document, { subtree: true, childList: true, characterData: true, attributes: true }); })()`);
        a.external.length = 0;
        await openHomebase(b, origin, { page: a }); await sleep2(1500);
        want(await a.eval(`privacy.on && !!document.querySelector('#privBar')`), '重新打开还是隐私模式');
        want(!(await a.eval(`JSON.stringify(window.__leak)`)).includes('SECRET') && (await a.eval(`window.__leak.length`)) === 0, '重新打开时私人内容画出来过：' + await a.eval(`JSON.stringify(window.__leak)`));
        want(!a.external.length, '重新打开时不该联网：' + JSON.stringify(a.external.slice(0, 5)));
        // I. 别的标签页跟着变；底部标记退出
        const { page: c } = await openHomebase(b, origin, { context: a.ctx }); await sleep2(1000);
        want(await c.eval(`privacy.on`) && !(await leaks(c)).length, '另一个标签页也是隐私模式');
        await a.front();
        await a.eval(`document.querySelector('#privBar button').click(), 1`); await sleep2(1500);
        want(!(await a.eval(`privacy.on`)) && !(await a.eval(`!!document.querySelector('#privBar')`)), '点「退出」应该退出');
        const back = await leaks();
        want(['SECRET-', 'secret.example.com'].every(x => back.includes(x)) && await a.eval(`document.title`) === 'SECRET-TITLE', '退出后一切照旧：' + JSON.stringify(back));
        want(await data() === d0, '退出后布局数据不变');
        want(await bgImg(), '退出后背景图片回来');
        await sleep2(800);
        want(!(await c.eval(`privacy.on`)) && (await leaks(c)).includes('SECRET-'), '另一个标签页跟着退出');
        await c.close();
        // J. 只藏选中的类别
        await J(`setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 300));
          const row = [...document.querySelectorAll('#sideBody .priv-opts > *')].find(x => x.textContent.includes('自己写的内容')); row.querySelector('.sw').click(); await new Promise(r => setTimeout(r, 400));
          [...document.querySelectorAll('#sideBody button')].find(x => x.textContent.startsWith('进入隐私模式')).click(); await new Promise(r => setTimeout(r, 1200)); return 1`);
        const part = await leaks();
        want(await a.eval(`privacy.on && !editing && privacy.hide.content === false`), '设置里进入、退出编辑、内容不藏：' + await a.eval(`JSON.stringify(privacy)`));
        want(part.includes('SECRET-') && !part.includes('secret.example.com') && await a.eval(`[...document.querySelectorAll('textarea')].some(t => t.value.startsWith('SECRET-NOTE')) && !document.body.outerHTML.includes('SECRET-SITE')`), '只藏网站、不藏便签：' + JSON.stringify(part));
        want(await a.eval(`chrome.storage.local.get('privacy').then(x => x.privacy.hide.content === false && x.privacy.on === true)`), '选项存在这台设备');
        // J2. 隐私模式下搜过的不记
        await J(`const i = document.querySelector('.search input'); i.focus(); i.value = 'demo query'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 200));
          i.closest('form').requestSubmit(); return 1`).catch(() => {});
        await sleep2(1200);
        await a.goto(`${origin}/ext/index.html`); await a.eval(`__hbWaitReady(20000)`, { timeout: 25000 }); await sleep2(500);
        want(await a.eval(`chrome.storage.local.get('searchHist').then(x => !(x.searchHist || []).includes('demo query'))`), '隐私模式下搜过的不该记下来');
        // K. 无障碍
        const ax = await J(`const b = document.querySelector('#privBar'), p = document.querySelector('.priv-ph'); return { u: __hbA11y.unnamed(b), l: [...__hbA11y.lowContrast(b), ...__hbA11y.lowContrast(p)] }`);
        want(!ax.u.length && !ax.l.length, '标记和占位的对比度、名字：' + JSON.stringify(ax));
        await J(`page.mode = 'dark'; applyPage(); await new Promise(r => setTimeout(r, 300)); return 1`);
        const axd = await J(`return [...__hbA11y.lowContrast(document.querySelector('#privBar')), ...__hbA11y.lowContrast(document.querySelector('.priv-ph'))]`);
        want(!axd.length, '深色下对比度：' + JSON.stringify(axd));
        // Z. 从没打开过的设备：一开始就是隐私模式（只藏内容、不藏网站）——第一次画就不联网、不画私人内容，网站图标不向网站或 Google 要
        const seed2 = JSON.parse(JSON.stringify(seed)); seed2.local.privacy = { on: true, hide: { links: false, history: false } };
        const { page: z } = await openHomebase(b, origin, { seed: seed2 }); await sleep2(2000);
        try {
          await z.eval(`(async () => { const i = document.querySelector('.search input'); i.focus(); i.value = 'exam'; i.dispatchEvent(new Event('input', { bubbles: true })); await new Promise(r => setTimeout(r, 1200)); return 1 })()`);
          want(!z.external.length, '一开始就是隐私模式时不该联网（包括搜索建议）：' + JSON.stringify(z.external.slice(0, 5)));
          want(await z.eval(`document.body.textContent.includes('SECRET-SITE') && !document.body.outerHTML.includes('SECRET-TODO') && document.querySelectorAll('.priv-ph').length > 5`), '只藏内容时网站照常显示、待办藏起来');
        } finally { await z.close(); }
        // L. 英文
        await J(`page.mode = 'light'; page.lang = 'en'; save(); flushSave(); return 1`); await openHomebase(b, origin, { page: a }); await sleep2(1200);
        const en = await J(`return { ph: [...document.querySelectorAll('.priv-ph')].map(x => x.textContent), bar: document.querySelector('#privBar')?.textContent }`);
        want(en.ph.some(t => /^Weather · hidden in privacy mode$/.test(t)) && /Privacy mode/.test(en.bar || ''), '英文：' + JSON.stringify(en).slice(0, 300));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'catalog',
    desc: '官方模板目录（HB-038）：「页面」里的「模板目录…」打开对话框（焦点在筛选上、没有无名控件、对比度够），列出 7 个主题和 4 个配方，每条有预览图、作者、版本、许可和适用版本；可以只看主题或配方；套用主题直接换（一次撤销），套用配方先弹配方预览；下载文件内容对得上；文件被改过不下载；版本太新的条目说明原因、不能套用；目录读不了时提示；只读扩展自己的文件、不联网；命令面板里有；英文界面是英文',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await a.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`;
      const openCat = async () => { await J(`document.querySelectorAll('.toast').forEach(t => t.remove()); setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#sideBody button')].find(x => x.textContent === i18n('模板目录…')).click(); return 1`); await until(`${card}?.querySelector('.cat-item')`); };
      const dlg = () => J(`const c = ${card}; if (!c) return null; return { title: c.querySelector('h3').textContent, focus: document.activeElement?.textContent, items: [...c.querySelectorAll('.cat-item')].map(x => ({ n: x.querySelector('.cat-n strong').textContent, k: x.querySelector('.cat-kind').textContent, m: x.querySelector('.cat-m').textContent, why: x.querySelector('.cat-why')?.textContent || '', thumb: x.querySelectorAll('.tp-m').length, off: !x.querySelector('button[aria-label^="套用"], button[aria-label^="Apply"]') })), unnamed: __hbA11y.unnamed(c), low: __hbA11y.lowContrast(c) }`);
      const btn = (name, label) => a.eval(`[...${card}.querySelectorAll('.cat-item')].find(x => x.querySelector('.cat-n strong').textContent === ${JSON.stringify(name)}).querySelector('button[aria-label^=${JSON.stringify(label)}]').click()`);
      const seg = (label) => a.eval(`[...${card}.querySelectorAll('.cat-seg button')].find(x => x.textContent === ${JSON.stringify(label)}).click()`);
      try {
        await a.front();
        // 记下页面发出的请求：只能读扩展自己的文件
        await a.eval(`(() => { window.__req = []; const of = window.fetch; window.__of = of; window.fetch = (u, ...x) => { window.__req.push(String(u)); return (window.__fakeFetch?.(String(u)) || of(u, ...x)); }; return 1; })()`);
        await a.eval(`(() => { const og = chrome.runtime.getManifest; chrome.runtime.getManifest = () => ({ ...og(), version: '${APPV}' }); return 1; })()`);
        // A. 打开
        await openCat();
        let d = await dlg();
        want(d?.title === '模板目录' && d.focus === '全部' && d.items.length === 11, '目录对话框：' + JSON.stringify(d && [d.title, d.focus, d.items.length]));
        want(d && !d.unnamed.length && !d.low.length, '目录没有无名控件、对比度够：' + JSON.stringify(d && [d.unnamed, d.low]));
        want(d?.items.every(i => i.m === `Homebase · 版本 1.0.0 · MIT 许可 · 适用于 Homebase ${APPV} 及以后` && i.thumb > 0 && !i.off && !i.why), '每条都有作者、版本、许可、适用版本和预览图：' + JSON.stringify(d?.items.slice(0, 2)));
        want(d?.items.filter(i => i.k === '主题').length === 7 && d.items.filter(i => i.k === '主页配方').map(i => i.n).join() === '研究,开发,工作,极简', '7 个主题、4 个配方：' + JSON.stringify(d?.items.map(i => i.n)));
        // B. 筛选
        await seg('主页配方'); d = await dlg(); want(d.items.length === 4 && d.items.every(i => i.k === '主页配方'), '只看配方：' + d.items.length);
        await seg('主题'); d = await dlg(); want(d.items.length === 7 && d.items.every(i => i.k === '主题'), '只看主题：' + d.items.length);
        await seg('全部');
        // C. 套用主题
        const before = await a.eval(`JSON.stringify({ page, root })`);
        await btn('夜间', '套用'); await sleep2(500);
        want(!(await a.eval(`!!${card}`)) && await a.eval(`HBTheme.matches(page, HBTheme.BUILTIN.find(t => t.id === 'night'), DEFAULT_PAGE)`), '套用主题后关掉目录、换上夜间主题');
        await a.eval(`undo()`); await sleep2(400);
        want(await a.eval(`JSON.stringify({ page, root })`) === before, '一次撤销回来');
        // D. 套用配方：先弹配方预览
        await openCat(); await btn('研究', '套用'); await sleep2(400);
        want(await a.eval(`${card}?.querySelector('h3')?.textContent`) === '套用主页配方「研究」', '套用配方要先弹配方预览');
        await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '取消').click()`); await sleep2(300);
        want(await a.eval(`JSON.stringify({ page, root })`) === before, '取消配方预览不改');
        // E. 下载：内容对得上
        await openCat();
        const got = await J(`let blob = null, name = ''; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); };
          const ac = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { name = this.download; };
          try { [...${card}.querySelectorAll('.cat-item')].find(x => x.querySelector('.cat-n strong').textContent === '工作').querySelector('button[aria-label^="下载"]').click(); await new Promise(r => setTimeout(r, 600)); }
          finally { URL.createObjectURL = oc; HTMLAnchorElement.prototype.click = ac; }
          return { name, f: blob ? JSON.parse(await blob.text()) : null }`);
        want(got.f?.kind === 'layout' && got.f.meta?.author === 'Homebase' && got.f.meta?.license === 'MIT' && /recipe-work\.json$/.test(got.name), '下载的文件：' + JSON.stringify([got.name, got.f?.kind, got.f?.meta]));
        // F. 文件被改过：不下载
        await a.eval(`(() => { window.__fakeFetch = (u) => u.endsWith('recipe-dev.json') ? Promise.resolve(new Response('{"app":"Homebase","kind":"layout","x":1}')) : null; return 1; })()`);
        const tamper = await J(`let blob = null; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); };
          try { [...${card}.querySelectorAll('.cat-item')].find(x => x.querySelector('.cat-n strong').textContent === '开发').querySelector('button[aria-label^="下载"]').click(); await new Promise(r => setTimeout(r, 600)); } finally { URL.createObjectURL = oc; }
          return !!blob`);
        want(!tamper && /和目录对不上/.test(await a.eval(toasts)), '文件被改过不该下载：' + await a.eval(toasts));
        await a.eval(`window.__fakeFetch = null; closeGroupDlg(); 1`); await sleep2(300);
        // G. 版本太新的条目：说明原因、不能套用
        await a.eval(`(() => { window.__fakeFetch = (u) => u.endsWith('catalog/index.json') ? window.__of(u).then(r => r.json()).then(x => { x.items.unshift({ ...x.items[0], id: 'future', name: { zh: '未来', en: 'Future' }, compat: { ...x.items[0].compat, minApp: '9.0' } }, { id: 'bad', kind: 'theme' }); return new Response(JSON.stringify(x)); }) : null; return 1; })()`);
        await openCat(); d = await dlg();
        const fu = d?.items.find(i => i.n === '未来');
        want(d?.items.length === 12 && fu?.off && /不能套用：需要 Homebase 9\.0 或更新的版本/.test(fu.why), '版本太新的条目要说明、不能套用、坏条目去掉：' + JSON.stringify([d?.items.length, fu]));
        await a.eval(`closeGroupDlg(); 1`); await sleep2(300);
        // H. 目录读不了
        await a.eval(`(() => { window.__fakeFetch = (u) => u.endsWith('catalog/index.json') ? Promise.resolve(new Response('nope', { status: 404 })) : null; return 1; })()`);
        await J(`document.querySelectorAll('.toast').forEach(t => t.remove()); [...document.querySelectorAll('#sideBody button')].find(x => x.textContent === i18n('模板目录…')).click(); await new Promise(r => setTimeout(r, 500)); return 1`);
        want(!(await a.eval(`!!${card}`)) && /模板目录读不了/.test(await a.eval(toasts)), '目录读不了要提示：' + await a.eval(toasts));
        await a.eval(`window.__fakeFetch = null; 1`);
        // I. 只读扩展自己的文件
        const reqs = await a.eval(`JSON.stringify(window.__req)`);
        want(JSON.parse(reqs).every(u => u.startsWith('/ext/catalog/') || u.startsWith(location.origin + '/ext/catalog/')), '只读扩展自带的目录文件：' + reqs.slice(0, 300));
        // J. 命令面板
        const pal = await J(`setEditing(false); openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = '模板目录'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 300)); const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); closePalette(); return rows`);
        want(pal.some(r => r.includes('模板目录…')), '命令面板里应该有「模板目录…」命令：' + JSON.stringify(pal));
        // K. 英文
        await J(`page.lang = 'en'; save(); flushSave(); return 1`); await a.eval(`location.reload()`).catch(() => {}); await sleep2(2500);
        await a.eval(`(() => { const og = chrome.runtime.getManifest; chrome.runtime.getManifest = () => ({ ...og(), version: '${APPV}' }); return 1; })()`);
        await J(`setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#sideBody button')].find(x => x.textContent === 'Template catalog…').click(); return 1`);
        await until(`${card}?.querySelector('.cat-item')`);
        d = await dlg();
        want(d?.title === 'Template catalog' && d.items.some(i => i.n === 'Research') && /^Homebase · version 1\.0\.0 · MIT license/.test(d.items[0].m) && !d.unnamed.length && !d.low.length, '英文目录：' + JSON.stringify(d && [d.title, d.items.map(i => i.n), d.items[0]?.m]));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'recipes-official',
    desc: '官方主页配方（HB-037）：点卡片先看预览（名字、焦点在「套用」、没有无名控件），列出会变什么；默认换主题并把自己的便签、待办、网站搬进配方的同类模块，放不下的用红字说；可以只换模块不换主题；取消不改；套用后示例内容不含个人数据、离线可用（没有网络请求）、英文界面显示英文示例；一次撤销全部回来',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
      const open = (id) => J(`setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 300)); const rc = RECIPES.find(x => x.id === '${id}');
        [...document.querySelectorAll('#side .tcards.recipes button')].find(b => b.querySelector('.tc-n').textContent === i18n(rc.name)).click(); await new Promise(r => setTimeout(r, 300)); return 1`);
      const dlg = () => J(`const c = ${card}; if (!c) return null; return { title: c.querySelector('h3').textContent, focus: document.activeElement?.textContent, boxes: [...c.querySelectorAll('.gopt input')].map(x => x.checked),
        changes: [...c.querySelectorAll('.imp-changes li')].map(x => (x.classList.contains('warn') ? '!' : '') + x.textContent), thumb: c.querySelectorAll('.rc-pv .tp-m').length, unnamed: __hbA11y.unnamed(c), low: __hbA11y.lowContrast(c) }`);
      const press = (label) => a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === ${JSON.stringify(label)}).click()`);
      const state = () => a.eval(`JSON.stringify({ page, root })`);
      try {
        await a.front();
        // 自己的内容：一条便签、一个待办、自己的网站、两条便签（配方研究只有一个便签，第二条放不下）
        await J(`const main = findRole('main') || root;
          main.kids = [P('note', { text: '我的便签' }), P('note', { text: '第二条便签' }), P('todo', { items: [{ id: 't1', text: '我的待办', done: false }] }), P('shortcuts', { links: [{ title: 'Mine', url: 'https://mine.example/' }] }), P('weather', { city: '杭州' })];
          save(); flushSave(); render(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const s0 = await state();
        // A. 预览
        await open('research');
        let d = await dlg();
        want(d?.title === '套用主页配方「研究」' && d.focus === '套用' && JSON.stringify(d.boxes) === '[true,true]', '预览：标题、焦点、默认两个都勾：' + JSON.stringify(d && [d.title, d.focus, d.boxes]));
        want(d && !d.unnamed.length && !d.low.length, '预览没有无名控件、对比度够：' + JSON.stringify(d && [d.unnamed, d.low]));
        const ch = (d?.changes || []).join(' / ');
        for (const re of [/^你 3 个模块的内容会放进配方里同类的模块/, /外观会变/, /!还有 2 个模块的内容在配方里没有地方放/, /模块：10 个 → 13 个/]) want(re.test(ch), '预览应该写出 ' + re + '：' + ch);
        want(d?.thumb === 8, '预览图画 8 个模块：' + d?.thumb);
        // B. 取消不改
        await press('取消'); await sleep2(300);
        want(await state() === s0, '取消后什么都不该变');
        // C. 不保留内容 → 预览改成示例内容；不换主题 → 没有外观变化
        await open('research');
        await J(`const [t, k] = ${card}.querySelectorAll('.gopt input'); t.click(); k.click(); await new Promise(r => setTimeout(r, 200)); return 1`);
        d = await dlg();
        want(!d.changes.some(x => /外观会变|放进配方/.test(x)) && d.changes.some(x => /现在的这些内容会被换掉/.test(x)), '不换主题、不保留内容时预览要跟着变：' + JSON.stringify(d.changes));
        await press('套用'); await sleep2(500);
        const r1 = await J(`const m = findRole('main'); return { mode: page.mode, font: page.font, types: m.kids.map(n => n.type), note: m.kids.find(n => n.type === 'note').text, links: m.kids.find(n => n.type === 'shortcuts').links.map(l => l.url), stored: __hbMock.local.layout.root ? JSON.stringify(__hbMock.local.layout.root) === JSON.stringify(root) : false, shelf: !!document.querySelector('#page .shelf, .shelf'), countdown: !!document.querySelector('.cd, [class*=countdown]') }`);
        const p0 = JSON.parse(s0).page;
        want(r1.mode === p0.mode && r1.font === p0.font, '不换主题时外观不变：' + JSON.stringify([r1.mode, r1.font]));
        want(r1.types.join() === 'text,clock,search,shortcuts,countdown,todo,note,shelf' && /问题：/.test(r1.note) && r1.links.includes('https://arxiv.org/') && r1.stored && r1.shelf, '套用研究配方的示例内容（稍后读要显示出来）：' + JSON.stringify(r1));
        await a.eval(`undo()`); await sleep2(400);
        want(await state() === s0, '一次撤销全部回来');
        // D. 默认：换主题 + 保留内容
        await open('research'); await press('套用'); await sleep2(500);
        const r2 = await J(`const m = findRole('main'); return { theme: HBTheme.matches(page, HBTheme.BUILTIN.find(t => t.id === 'paper'), DEFAULT_PAGE), note: m.kids.find(n => n.type === 'note').text, todo: m.kids.find(n => n.type === 'todo').items.map(i => i.text), links: m.kids.find(n => n.type === 'shortcuts').links.map(l => l.url), snap: (__hbMock.local.layoutSnapshots || []).some(s => s.reason === 'recipe') }`);
        want(r2.theme && r2.note === '我的便签' && r2.todo.join() === '我的待办' && r2.links.join() === 'https://mine.example/' && r2.snap, '默认换主题并保留自己的内容：' + JSON.stringify(r2));
        await a.eval(`undo()`); await sleep2(400);
        // 书签文件夹做的网站连来源一起搬；没改过的默认网站不盖掉配方的示例网站
        const r3 = await J(`const m = findRole('main'), old = m.kids, rc = RECIPES.find(x => x.id === 'research'), sc = (k) => recipeResult(rc, {}).kids.find(n => n.type === 'shortcuts');
          m.kids = [P('shortcuts', { source: 'folder', folder: '1', links: [] })]; const f = sc(); m.kids = [P('shortcuts')]; const d = sc(); m.kids = old;
          return { src: f.source, folder: f.folder, links: d.links.map(l => l.url) }`);
        want(r3.src === 'folder' && r3.folder === '1', '书签文件夹做的网站要连来源一起搬：' + JSON.stringify(r3));
        want(r3.links.includes('https://arxiv.org/'), '没改过的默认网站不该盖掉配方的示例网站：' + JSON.stringify(r3.links));
        want(await state() === s0, '算预览不该改现在的布局');
        // E. 每个配方都离线可用：套用时不发网络请求（天气、新闻都没有），示例内容不含个人数据
        for (const id of ['dev', 'work', 'minimal']) {
          await J(`window.__fetches = 0; if (!window.__of) { window.__of = window.fetch; window.fetch = (...x) => { window.__fetches++; return window.__of(...x); }; } return 1`);
          await open(id); await press('套用'); await sleep2(800);
          const r = await J(`const m = findRole('main'); return { n: m.kids.length, f: window.__fetches, s: JSON.stringify(m.kids), low: (setEditing(false), await new Promise(r => setTimeout(r, 300)), __hbA11y.lowContrast()) }`);
          want(r.n > 0 && r.f === 0, id + '：套用后不该发网络请求：' + r.f);
          want(!r.low.length, id + '：套用后对比度不够：' + r.low.slice(0, 2).join('；'));
          await a.eval(`undo()`); await sleep2(400);
        }
        want(await state() === s0, '撤销后回到最开始');
        // F. 英文界面：示例内容是英文
        await J(`page.lang = 'en'; save(); flushSave(); return 1`); await a.eval(`location.reload()`).catch(() => {}); await sleep2(2500);
        await J(`setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#side .tcards.recipes button')].find(b => b.querySelector('.tc-n').textContent === 'Work').click(); await new Promise(r => setTimeout(r, 300)); return 1`);
        d = await dlg();
        want(d?.title === 'Apply the “Work” recipe' && d.focus === 'Apply' && !d.unnamed.length && !d.low.length, '英文预览：' + JSON.stringify(d && [d.title, d.focus, d.unnamed, d.low]));
        await press('Apply'); await sleep2(500);
        const en = await J(`const m = findRole('main'); return [m.kids.find(n => n.type === 'note').title, m.kids.find(n => n.type === 'todo').title]`);
        want(JSON.stringify(en) === '["Meeting notes","To-do"]' || JSON.stringify(en) === '["Meeting notes","To-dos"]', '英文界面套用后示例是英文：' + JSON.stringify(en));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'editor-tiers',
    desc: '属性分「常用 / 高级」（HB-018）：每种模块默认只显示常用属性，高级设置收起；展开后一项不少；收起时提示改过几项高级设置，改过的值照常生效；展开状态记住；页面设置同样分层',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      try {
        const r = await inPage(a, `
          const keys = () => [...document.querySelectorAll('#sideBody .f[data-k]')].map(x => x.dataset.k);
          const tg = () => document.querySelector('#sideBody .advtg');
          const setOpen = async (v) => { if (advOpen !== v) { tg().click(); await new Promise(r => setTimeout(r, 50)); } };
          setEditing(true); await new Promise(r => setTimeout(r, 100));
          const out = { fails: [], counts: {} };
          const seen = new Set(); const nodes = []; walk(root, n => { if (!seen.has(n.type) && n.id !== 'root') { seen.add(n.type); nodes.push(n); } });
          for (const n of nodes) {
            select(n.id); tab = 'block'; renderSide(); await new Promise(r => setTimeout(r, 30));
            if (tg()) await setOpen(false);
            const closed = keys();
            // 除了代码里的分类，再用一份写死的清单核对：路线图说常用只含尺寸、对齐、间距、颜色、内容，定位、类名这些一定不在常用里
            const MUST_ADV = ['pos', 'anchor', 'x', 'y', 'z', 'cls', 'us', 'ctx', 'disp', 'maxW', 'minH', 'rspan', 'grow', 'self', 'frost', 'wrap', 'cgap'];
            const advShown = closed.filter(k => MUST_ADV.includes(k) || ADV_LAY.has(k) || isAdvContent(n.type, k));
            if (advShown.length) out.fails.push(n.type + '：收起时显示了高级属性 ' + advShown.join(','));
            if (tg() && tg().getAttribute('aria-expanded') !== 'false') out.fails.push(n.type + '：收起时 aria-expanded 不是 false');
            // 应有的全部属性：内容 + 布局（和分层之前一样的列表）
            const par = locate(n.id).p;
            const all = [...(n.kids ? [] : [ALIGN_FIELD]), ...TYPES[n.type].fields].filter(s => !s.when || s.when(n)).map(s => s.k)
              .concat(layFields(n, par).filter(s => !s.h).map(s => s.k));
            if (tg()) await setOpen(true);
            const open = keys();
            const lost = all.filter(k => !open.includes(k));
            if (lost.length) out.fails.push(n.type + '：展开后还缺 ' + lost.join(','));
            if (tg() && tg().getAttribute('aria-expanded') !== 'true') out.fails.push(n.type + '：展开后 aria-expanded 不是 true');
            out.counts[n.type] = closed.length + ' / ' + all.length;
          }
          // 改过的高级设置：收起时提示数量，值照常生效
          const sc = nodes.find(n => n.type === 'search');
          sc.lay.cls = 'my-search'; sc.lay.maxW = '500px'; sc.height = 60; save(); render(); await new Promise(r => setTimeout(r, 200));
          select(sc.id); tab = 'block'; renderSide(); await setOpen(false);
          out.badge = tg().textContent;
          out.applied = !!document.querySelector('.node[data-id="' + sc.id + '"].my-search');
          // 展开状态记住（刷新后用）
          await setOpen(true); out.ls = localStorage.getItem('hbAdvOpen');
          // 页面设置
          tab = 'page'; renderSide(); await setOpen(false);
          const pc = keys();
          const pAdv = pc.filter(k => ['css', 'cssOff', 'narrow', 'nosel', 'bgMenu'].includes(k) || ADV_PAGE.has(k)); if (pAdv.length) out.fails.push('页面：收起时显示了 ' + pAdv.join(','));
          page.css = '.x{}'; renderSide(); out.pbadge = tg().textContent;
          await setOpen(true); const po = keys();
          const pAll = PAGE_FIELDS.flatMap(([, fs]) => fs).filter(s => !s.when || s.when(page)).map(s => s.k);
          const pLost = pAll.filter(k => !po.includes(k)); if (pLost.length) out.fails.push('页面：展开后还缺 ' + pLost.join(','));
          out.counts.page = pc.length + ' / ' + pAll.length;
          return out;`);
        const fails = [...r.fails];
        if (!r.badge.includes('3')) fails.push(`搜索框改了 3 项高级设置（类名、最大宽度、高度），提示是「${r.badge}」`);
        if (!r.applied) fails.push('高级设置收起时，改过的 CSS 类名没有生效');
        if (r.ls !== '1') fails.push('展开状态没有记住');
        if (!r.pbadge.includes('1')) fails.push(`页面改了自定义 CSS，收起时的提示是「${r.pbadge}」`);
        console.log('    常用 / 全部：' + Object.entries(r.counts).map(([k, v]) => k + ' ' + v).join('，'));
        // 刷新后还是展开的
        await openHomebase(b, origin, { page: a });
        const after = await inPage(a, `setEditing(true); const n = H.note(); select(n.id); tab = 'block'; renderSide(); await new Promise(r => setTimeout(r, 50)); return document.querySelector('#sideBody .advtg')?.getAttribute('aria-expanded')`);
        if (after !== 'true') fails.push('刷新后高级设置又收起了');
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'tree-lock',
    desc: '锁定（HB-019）：锁定的模块和锁定容器里的模块在结构树和画布上都不能拖，删除键、上移下移、包进容器、拆开、往里加都被挡住并说明原因（提示里能直接解锁）；放不进锁定的容器（没有落点提示），放进别的容器照常；设置和内容照常能改；锁定和隐藏互不影响；能撤销；没锁的模块配置里不多字段；刷新后还在',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      try {
        const r = await inPage(a, `
          const sleep = (ms) => new Promise(r => setTimeout(r, ms));
          const row = (id) => document.querySelector('#sideBody .tr[data-id="' + id + '"]');
          const nodeEl = (id) => document.querySelector('.node[data-id="' + id + '"]');
          const tool = (id, sel) => !!nodeEl(id)?.querySelector(':scope > .tools ' + sel);
          const parentOf = (id) => locate(id)?.p?.id;
          const tdrag = (src, dst, k) => {
            const d = new DataTransfer(), st = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: d });
            row(src).dispatchEvent(st);
            const rc = row(dst).getBoundingClientRect(), at = { bubbles: true, cancelable: true, dataTransfer: d, clientX: rc.left + 10, clientY: rc.top + rc.height * k };
            const ov = new DragEvent('dragover', at); row(dst).dispatchEvent(ov);
            const cls = row(dst).className, over = ov.defaultPrevented && !!drag?.at; // HB-020：拖模块时总会接管 dragover，能不能放看记下的落点（合成事件里 dropEffect 设不上）
            if (over) row(dst).dispatchEvent(new DragEvent('drop', at)); row(src)?.dispatchEvent(new DragEvent('dragend', { bubbles: true }));
            return { started: !st.defaultPrevented, over, mark: /dz-/.test(cls) };
          };
          const cdrag = (src, dst) => {
            const d = new DataTransfer(); nodeEl(src).dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: d }));
            const t = nodeEl(dst), rc = t.getBoundingClientRect();
            const ov = new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: d, clientX: rc.left + rc.width / 2, clientY: rc.top + rc.height / 2 });
            t.dispatchEvent(ov); const mark = /dz-/.test(t.className);
            const over = ov.defaultPrevented && !!drag?.at;
            nodeEl(src)?.dispatchEvent(new DragEvent('dragend', { bubbles: true })); endDrag();
            return { over, mark };
          };
          const o = {};
          setEditing(true); selId = null; tab = 'block'; renderSide(); await sleep(300);
          // 1. 在结构树上锁定
          row('note-12').querySelector('.lkb').click(); await sleep(150);
          o.locked = locate('note-12').n.lay.lock === true;
          o.pressed = row('note-12').querySelector('.lkb').getAttribute('aria-pressed');
          o.rowDraggable = row('note-12').draggable;
          o.canvas = { handle: tool('note-12', '.handle'), del: tool('note-12', '.danger'), badge: tool('note-12', '.lkb') };
          // 2. 删除键、上移、包进容器、树上拖动
          const order0 = JSON.stringify(findRole('main').kids.map(k => k.id));
          select('note-12'); await sleep(80); document.activeElement?.blur();
          document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true })); await sleep(50);
          o.delToast = H.toast(); o.delUnlockBtn = !!document.querySelector('.toast button');
          o.stillThere = !!locate('note-12');
          o.selhead = { pressed: document.querySelector('#sideBody .selhead .mini[aria-pressed="true"]') != null, hint: document.querySelector('#sideBody .lockhint')?.textContent || '' };
          moveBy('note-12', -1); moveBy('note-12', 1); wrapInBox('note-12'); await sleep(50);
          o.orderSame = JSON.stringify(findRole('main').kids.map(k => k.id)) === order0;
          o.treeDragLocked = tdrag('note-12', 'todo-13', 0.9);
          o.canvasDragLocked = (() => { const d = new DataTransfer(); nodeEl('note-12').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: d })); const ok = drag?.id === 'note-12'; nodeEl('note-12').dispatchEvent(new DragEvent('dragend', { bubbles: true })); return ok; })();
          o.orderSame2 = JSON.stringify(findRole('main').kids.map(k => k.id)) === order0;
          // 3. 设置和内容照常能改
          H.type('锁定后照常能写'); await sleep(50); o.text = locate('note-12').n.text;
          // 4. 锁定和隐藏互不影响
          row('note-12').querySelector('.eye').click(); await sleep(100);
          o.hideThenLock = [locate('note-12').n.lay.hide, locate('note-12').n.lay.lock];
          setEditing(false); await sleep(300); o.hiddenOutside = !nodeEl('note-12');
          setEditing(true); tab = 'block'; renderSide(); await sleep(300);
          row('note-12').querySelector('.lkb').click(); await sleep(100);
          o.unlockKeepsHide = [locate('note-12').n.lay.hide, 'lock' in locate('note-12').n.lay];
          o.hiddenDraggable = row('note-12').draggable && tool('note-12', '.handle');
          row('note-12').querySelector('.eye').click(); await sleep(100);
          // 5. 锁定的容器：里面的模块一起锁定
          setLock('box-1', true); await sleep(150);
          o.kids = { lkIn: row('box-3').classList.contains('lk-in'), drag3: row('box-3').draggable, drag4: row('link-4').draggable, handle4: tool('link-4', '.handle'), handleNote: tool('note-12', '.handle') };
          o.dropIn = tdrag('note-12', 'box-1', 0.5);
          o.dropBeside = tdrag('note-12', 'link-4', 0.1);
          o.afterRefused = parentOf('note-12');
          o.dragOut = tdrag('link-4', 'note-12', 0.1);
          o.canvasIn = cdrag('note-12', 'box-1');
          o.canvasOk = cdrag('note-12', 'box-8');
          o.dropOk = tdrag('note-12', 'todo-13', 0.9);
          o.afterOk = [parentOf('note-12'), locate('note-12').i - locate('todo-13').i];
          const k1 = locate('box-1').n.kids.length, k3 = locate('box-3').n.kids.length;
          select('box-1'); addNode('note'); await sleep(50);
          dup('link-4'); unwrap('box-3'); remove('link-5'); await sleep(50);
          o.headerSame = locate('box-1').n.kids.length === k1 && locate('box-3').n.kids.length === k3 && !!locate('link-5') && parentOf('box-3') === 'box-1';
          setLock('clock-9', true); remove('box-8'); await sleep(50);
          o.mainKept = !!locate('box-8'); o.mainToast = H.toast();
          setLock('clock-9', false);
          remove('box-3'); await sleep(50); o.box3Toast = H.toast();
          document.querySelector('.toast button')?.click(); await sleep(100);
          o.unlockedByToast = !HBTree.isLocked(locate('box-1').n);
          // 6. 能撤销；没锁的模块不多字段
          flushSave(); o.noLockStored = !H.stored().includes('"lock"');
          setLock('note-12', true); flushSave(); o.oneLockStored = (H.stored().match(/"lock"/g) || []).length;
          undo(); await sleep(100); o.undone = !HBTree.isLocked(locate('note-12').n);
          redo(); await sleep(100); flushSave();
          o.low = __hbA11y.lowContrast(document.querySelector('#side'));
          o.unnamed = __hbA11y.unnamed(document.querySelector('#side'));
          return o;`);
        const want = (ok, msg) => { if (!ok) fails.push(msg); };
        want(r.locked && r.pressed === 'true', '点结构树上的锁没有锁定（或 aria-pressed 不对）');
        want(r.rowDraggable === false, '锁定的行还能拖');
        want(!r.canvas.handle && !r.canvas.del && r.canvas.badge, `画布上锁定的模块还有拖动手柄或删除按钮：${JSON.stringify(r.canvas)}`);
        want(r.stillThere && r.delToast.includes('已锁定') && r.delUnlockBtn, `删除键删掉了锁定的模块，或者没有说明：「${r.delToast}」`);
        want(r.selhead.pressed && r.selhead.hint.includes('已锁定'), '属性面板没有显示锁定状态');
        want(r.orderSame && r.orderSame2, '上移、下移、包进容器或拖动改变了锁定模块的位置');
        want(!r.treeDragLocked.started, '结构树上锁定的行能开始拖动');
        want(!r.canvasDragLocked, '画布上锁定的模块能开始拖动');
        want(r.text === '锁定后照常能写', '锁定后模块内容不能改');
        want(r.hideThenLock[0] === true && r.hideThenLock[1] === true && r.hiddenOutside, '隐藏锁定的模块时锁定被改了，或退出编辑后还显示');
        want(r.unlockKeepsHide[0] === true && r.unlockKeepsHide[1] === false, `解锁时改了隐藏，或留下了 lock 字段：${JSON.stringify(r.unlockKeepsHide)}`);
        want(r.hiddenDraggable, '隐藏（没锁定）的模块不能拖了');
        want(r.kids.lkIn && !r.kids.drag3 && !r.kids.drag4 && !r.kids.handle4 && r.kids.handleNote, `锁定容器里的模块还能拖：${JSON.stringify(r.kids)}`);
        want(!r.dropIn.over && !r.dropIn.mark && !r.dropBeside.over && !r.dropBeside.mark, '结构树上能放进锁定的容器（显示了落点）');
        want(r.afterRefused === 'box-8', `被拒绝的放置还是移动了模块（现在在 ${r.afterRefused}）`);
        want(!r.dragOut.started, '能从锁定的容器里拖出模块');
        want(!r.canvasIn.over && !r.canvasIn.mark, '画布上能放进锁定的容器');
        want(r.canvasOk.over && r.dropOk.over && r.afterOk[0] === 'box-8' && r.afterOk[1] === 1, `没锁的容器反而放不进了：${JSON.stringify([r.canvasOk, r.dropOk, r.afterOk])}`);
        want(r.headerSame, '往锁定的容器里加模块、复制、拆开或删除时改了它');
        want(r.mainKept && r.mainToast.includes('已锁定'), '删除外层容器时连锁定的模块一起删了');
        want(r.box3Toast.includes('已锁定') && r.unlockedByToast, '提示里的「解锁」没有解锁');
        want(r.noLockStored, '没有锁定的模块时，保存的配置里还有 lock 字段');
        want(r.oneLockStored === 1, `锁定一个模块后配置里有 ${r.oneLockStored} 个 lock 字段`);
        want(r.undone, '锁定不能撤销');
        if (r.low.length) fails.push('侧栏文字对比度不够：' + r.low.slice(0, 3).join('、'));
        if (r.unnamed.length) fails.push('侧栏有没名字的按钮：' + r.unnamed.slice(0, 3).join('、'));
        await new Promise(res => setTimeout(res, 400));
        await openHomebase(b, origin, { page: a });
        const after = await inPage(a, `setEditing(true); tab = 'block'; renderSide(); await new Promise(r => setTimeout(r, 300));
          return { lock: HBTree.isLocked(locate('note-12').n), row: document.querySelector('#sideBody .tr[data-id="note-12"]')?.classList.contains('lk') }`);
        want(after.lock && after.row, '刷新后锁定丢了');
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'tree-search-fold',
    desc: '结构树（HB-019）：按名称、类型搜索，只显示命中的行和它的外层（搜索时不管折叠），高亮、计数、没有结果有说明；回车选中第一个并把画布滚到它（在别的分页里也能切过去）；Esc 只清空搜索不退出编辑；折叠只记在这台电脑上、不改配置、刷新后还在；在画布上选中折叠容器里的模块会展开；方向键、Home / End 能浏览和折叠',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const key = async (k) => { for (const type of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code: k, windowsVirtualKeyCode: { Escape: 27, Enter: 13, ArrowDown: 40, ArrowUp: 38, ArrowLeft: 37, ArrowRight: 39, Home: 36, End: 35 }[k] || 0 }); };
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      try {
        await a.front();
        const P = `const sleep = (ms) => new Promise(r => setTimeout(r, ms));
          const row = (id) => document.querySelector('#sideBody .tr[data-id="' + id + '"]');
          const inp = () => document.querySelector('#sideBody .tsearch');
          const typeQ = async (v) => { const i = inp(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); await sleep(50); };
          const vis = () => [...document.querySelectorAll('#sideBody .tree .tr')].filter(r => r.getClientRects().length).map(r => r.dataset.id);
          const cnt = () => document.querySelector('#sideBody .tcount')?.textContent || '';`;
        const s1 = await inPage(a, `${P}
          setEditing(true); selId = null; tab = 'block'; renderSide(); await sleep(300);
          flushSave(); const body = () => { const l = __hbMock.local.layout; return JSON.stringify({ page: l.page, root: l.root }); }; const stored0 = body();
          setFold('box-8', true); await sleep(50);
          const o = { label: inp()?.getAttribute('aria-label') || inp()?.ariaLabel || '', foldedHides: !vis().includes('note-12') };
          await typeQ('便签');
          const exp = []; walk(root, n => { if ((nodeName(n) + ' ' + TYPES[n.type].name).includes('便签')) exp.push(n.id); });
          const hits = [...document.querySelectorAll('#sideBody .tr.hit')].map(r => r.dataset.id);
          const shouldSee = new Set(); exp.forEach(id => HBTree.pathTo(root, id).forEach(n => shouldSee.add(n.id)));
          o.exp = exp.sort(); o.hits = hits.sort(); o.vis = vis().sort(); o.shouldSee = [...shouldSee].sort();
          o.mark = !!row('note-12')?.querySelector('.nm mark'); o.cnt = cnt();
          o.low = __hbA11y.lowContrast(document.querySelector('#side'));
          await typeQ('没有这个模块zzz'); o.none = { cnt: cnt(), vis: vis().length };
          await typeQ(''); o.cleared = { vis: vis().includes('note-12'), cnt: cnt() };
          flushSave(); /* 先把还在等的保存写下去再比；savedAt 每次写都会变，不比它 */ o.storedSame = body() === stored0; o.ls = localStorage.getItem('hbTreeFold') || '';
          // 每个内置主题下：选中的行、隐藏的行、隐藏容器里的行、搜索时变淡的外层行，文字对比度都够
          o.themeLow = [];
          const saved = JSON.stringify({ page, root });
          locate('todo-13').n.lay.hide = true; locate('box-3').n.lay.hide = true; setFold('box-8', false);
          for (const t of HBTheme.BUILTIN) {
            const settle = () => document.getAnimations().forEach(x => { try { x.finish(); } catch (_) {} }); // 侧栏淡入动画会改透明度，量之前先让它走完
            // lowContrast 跳过 .hid（被隐藏的模块），结构树上隐藏的行单独量
            const hidRows = () => ['todo-13', 'box-3', 'link-5'].map(id => row(id)?.querySelector('.nm')).filter(e => e && e.getClientRects().length)
              .map(e => [e, __hbA11y.contrast(e)]).filter(([, c]) => c != null && c < 4.5).map(([e, c]) => e.textContent + ' ' + c.toFixed(2));
            const measure = () => { settle(); return [...__hbA11y.lowContrast(document.querySelector('#side')), ...hidRows()]; };
            applyTheme(t); await sleep(250); select('link-4'); await sleep(100); await typeQ('便签');
            const low = measure();
            await typeQ('待办'); low.push(...measure());
            await typeQ(''); low.push(...measure());
            if (low.length) o.themeLow.push(t.id + '：' + [...new Set(low)].slice(0, 3).join('、'));
          }
          o.rowsChecked = ['link-4', 'todo-13', 'box-3', 'link-5'].map(id => row(id)?.className || '').join(' | ');
          ({ page, root } = JSON.parse(saved)); selId = null; save(); render(); setFold('box-8', true); await sleep(200);
          return o;`);
        want(s1.label, '搜索框没有可读的名字');
        want(s1.foldedHides, '折叠后里面的模块还显示');
        want(s1.exp.length >= 2 && JSON.stringify(s1.hits) === JSON.stringify(s1.exp), `搜索「便签」命中 ${s1.hits.join(',')}，应为 ${s1.exp.join(',')}`);
        want(JSON.stringify(s1.vis) === JSON.stringify(s1.shouldSee), `搜索时显示的行不对：${s1.vis.join(',')}，应为 ${s1.shouldSee.join(',')}（搜索时要忽略折叠）`);
        want(s1.mark && s1.cnt.includes(String(s1.exp.length)), `没有高亮或计数不对：「${s1.cnt}」`);
        want(s1.none.cnt.includes('没有匹配') && s1.none.vis === 0, `没有结果时：${JSON.stringify(s1.none)}`);
        want(!s1.cleared.vis && s1.cleared.cnt === '', '清空搜索后没有回到折叠状态');
        want(s1.storedSame, '折叠或搜索改了保存的配置');
        want(s1.ls.includes('box-8'), '折叠状态没有记在本机');
        if (s1.low.length) fails.push('搜索时侧栏对比度不够：' + s1.low.slice(0, 3).join('、'));
        if (s1.themeLow.length) fails.push('结构树对比度不够：' + s1.themeLow.join('；'));
        if (!/on/.test(s1.rowsChecked) || !/hid-in/.test(s1.rowsChecked) || !/\bhid\b/.test(s1.rowsChecked)) fails.push('对比度检查没有覆盖到选中 / 隐藏的行：' + s1.rowsChecked);

        // 刷新后还折叠着；在画布上选中里面的模块会展开
        await openHomebase(b, origin, { page: a }); await a.front();
        const s2 = await inPage(a, `${P}
          setEditing(true); selId = null; tab = 'block'; renderSide(); await sleep(300);
          const o = { folded: !vis().includes('note-12') && row('box-8').getAttribute('aria-expanded') === 'false' };
          select('note-12'); await sleep(200);
          const rc = row('note-12')?.getBoundingClientRect(), sb = document.querySelector('#sideBody').getBoundingClientRect();
          o.unfolded = vis().includes('note-12') && !(localStorage.getItem('hbTreeFold') || '').includes('box-8');
          o.inView = !!rc && rc.top >= sb.top - 1 && rc.bottom <= sb.bottom + 1;
          // 回车定位：分页第二页里的便签，在页面下方
          locate('note-29').n.name = '深处的便签'; commit(); selId = null; renderSide(); await sleep(300);
          window.scrollTo(0, 0); await sleep(100);
          o.belowFold = (document.querySelector('.node[data-id="tabs-25"]')?.getBoundingClientRect().top || 0) > innerHeight;
          await typeQ('深处'); inp().focus();
          return o;`);
        want(s2.folded, '刷新后折叠状态丢了');
        want(s2.unfolded && s2.inView, `在画布上选中折叠容器里的模块，结构里没有展开或看不到：${JSON.stringify(s2)}`);
        if (!s2.belowFold) fails.push('测试前提不成立：分页模块不在首屏以下');
        await key('Enter');
        await new Promise(res => setTimeout(res, 300));
        const s3 = await inPage(a, `${P}
          const t = document.querySelector('.node[data-id="note-29"]'), rc = t?.getBoundingClientRect();
          const o = { sel: selId, flash: !!t?.classList.contains('flash'), visible: !!rc && rc.height > 0 && rc.top >= 0 && rc.bottom <= innerHeight, focus: document.activeElement === inp(), q: inp()?.value };
          await sleep(900); const rc2 = document.querySelector('.node[data-id="note-29"]')?.getBoundingClientRect();
          o.visibleLater = !!rc2 && rc2.height > 0 && rc2.top >= 0 && rc2.bottom <= innerHeight;
          return o;`);
        want(s3.sel === 'note-29', `回车没有选中第一个结果（选中了 ${s3.sel}）`);
        want(s3.visibleLater, '回车后画布没有滚到这个模块（或没切到它所在的分页）');
        want(s3.flash, '定位后模块没有闪一下提示位置');
        want(s3.focus && s3.q === '深处', '回车后焦点或搜索词丢了');
        await key('Escape');
        const s4 = await inPage(a, `${P} return { q: inp()?.value, editing, vis: vis().length }`);
        want(s4.q === '' && s4.editing, `Esc 应该只清空搜索：${JSON.stringify(s4)}`);

        // 方向键
        await inPage(a, `document.querySelector('#sideBody .tr[data-id="root"]').focus()`);
        const seq = [];
        const focusId = () => inPage(a, `return document.activeElement?.dataset?.id || ''`);
        await key('ArrowDown'); seq.push(await focusId());
        await key('ArrowLeft'); seq.push(await inPage(a, `return document.querySelector('#sideBody .tr[data-id="box-1"]').getAttribute('aria-expanded') + ':' + (document.activeElement?.dataset?.id || '')`));
        await key('ArrowRight'); seq.push(await inPage(a, `return document.querySelector('#sideBody .tr[data-id="box-1"]').getAttribute('aria-expanded')`));
        await key('ArrowRight'); seq.push(await focusId());
        await key('ArrowLeft'); seq.push(await focusId());
        await key('End'); seq.push(await focusId());
        await key('Home'); seq.push(await focusId());
        await key('ArrowUp'); seq.push(await focusId());
        const lastVis = await inPage(a, `${P} const v = vis(); return v[v.length - 1]`);
        const wantSeq = ['box-1', 'false:box-1', 'true', 'bmbar-2', 'box-1', lastVis, 'root', 'root'];
        want(JSON.stringify(seq) === JSON.stringify(wantSeq), `方向键：${seq.join(' → ')}，应为 ${wantSeq.join(' → ')}`);
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'drag-feedback',
    desc: '拖放（HB-020，真实拖动）：经过的地方写清楚会放进哪个容器、第几个，画插入线、框出容器，放下的结果和显示的一致；原地不动、放进自己里面、锁定的容器写明原因且放下什么都不改；Esc（取消）、放在别处后状态全部复原、不进撤销；结构树和画布可以互相拖；点一下手柄不拖时模块不会一直可拖；自由定位拖到一半按 Esc 回到原处',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      const st = async () => JSON.parse(await a.eval(DRAG_STATE));
      const pt = (sel, fx = 0.5, fy = 0.5) => a.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width * ${fx}), y: Math.round(r.top + r.height * ${fy}) }; })()`);
      const prep = (js) => a.eval(`(async () => { ${js}; await new Promise(r => setTimeout(r, 250)); })()`);
      // 先把鼠标移到模块上（悬停会调整工具条的位置），再量手柄
      const handle = async (id) => {
        await prep(`select('${id}'); document.querySelector('.node[data-id="${id}"]').scrollIntoView({ block: 'center' })`);
        const c = await pt(`.node[data-id="${id}"]`, 0.5, 0.6); await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c.x, y: c.y }); await sleep(120);
        const h = await pt(`.node[data-id="${id}"] > .tools .handle`); await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: h.x, y: h.y }); await sleep(120);
        return pt(`.node[data-id="${id}"] > .tools .handle`);
      };
      const snap = () => a.eval(`(() => { flushSave(); return JSON.stringify({ root: JSON.stringify(root), u: undoStack.length }); })()`);
      const where = (id) => a.eval(`(() => { const L = locate('${id}'); return L ? L.p.id + '#' + L.i : null; })()`);
      try {
        await a.front();
        await prep(`setEditing(true); tab = 'block'; renderSide()`);
        // A. 画布上能放的地方：说明、插入线、容器框和放下后的位置一致
        let h = await handle('note-12');
        const tgt = await pt('.node[data-id="weather-14"]', 0.92, 0.5), self = await pt('.node[data-id="note-12"]', 0.5, 0.3);
        const u0 = JSON.parse(await snap()).u;
        const nextHalf = await pt('.node[data-id="todo-13"]', 0.12, 0.5); // 后一个模块的前半边：放下去位置不变
        const [sSelf, sNext, sA] = await realDrag(a, h, [{ ...self, probe: DRAG_STATE }, { ...nextHalf, probe: DRAG_STATE }, { ...tgt, probe: DRAG_STATE }]);
        const A = JSON.parse(sA), S0 = JSON.parse(sSelf), SN = JSON.parse(sNext);
        want(SN.chip.includes('位置不变') && !SN.line && !SN.host.length && !SN.at, `放到后一个模块前面应写「位置不变」、没有插入线：${JSON.stringify(SN)}`);
        want(S0.chip.includes('位置不变') && !S0.line && !S0.at, `拖到自己身上应写「位置不变」且不能放：${JSON.stringify(S0)}`);
        want(A.at && A.plan && A.line && A.line.width > 0 && A.line.height > 0, `能放的地方没有插入线或落点：${JSON.stringify(A)}`);
        want(A.plan && A.chip.includes('天气') && A.chip.includes(A.plan.hostName) && A.chip.includes(String(A.plan.index + 1)), `说明没写清目标、容器和位置：「${A.chip}」`);
        want(A.plan && A.host.length === 1 && A.host[0] === A.plan.host, `框出的容器 ${A.host} 不是接收的容器 ${A.plan?.host}`);
        want(A.chipBox && A.chipBox.left >= 0 && A.chipBox.right <= 1280 + 1, '说明跑出了窗口');
        want(!A.low.length, '说明的文字对比度不够：' + A.low.join('、'));
        const after = await where('note-12');
        want(A.plan && after === A.plan.host + '#' + A.plan.index, `放下后在 ${after}，显示的是 ${A.plan?.host}#${A.plan?.index}`);
        const SA = await st(); want(!SA.chip && !SA.line && !SA.host.length && !SA.marks.length && !SA.at, '放下后提示没清掉');
        want(JSON.parse(await snap()).u === u0 + 1, '一次拖放应该是一步撤销');
        await prep(`undo()`);
        want(await where('note-12') === 'box-8#3', '撤销后没回到原位');

        // B. 放进自己里面：写原因，放下不改；C. 锁定的容器
        const s1 = await snap();
        h = await handle('box-3');
        // 画布上 box-3 的工具条盖住了里面的模块，所以拖到结构树里它的子模块那一行
        await prep(`document.querySelector('#sideBody .tr[data-id="link-5"]').scrollIntoView({ block: 'center' })`);
        const bp = await pt('#sideBody .tr[data-id="link-5"]', 0.4, 0.5);
        const bHit = await a.eval(`(() => { const e = document.elementFromPoint(${bp.x}, ${bp.y}); return __hbA11y.desc(e) + ' / ' + e.closest('.node')?.dataset.id; })()`);
        const [B] = await realDrag(a, h, [{ ...bp, probe: DRAG_STATE }]);
        const Bs = JSON.parse(B);
        want(Bs.bad && Bs.chip.includes('自己') && !Bs.line && !Bs.host.length && !Bs.at, `放进自己里面时（${bHit}）：${JSON.stringify(Bs)}`);
        await prep(`setLock('box-1', true)`);
        const s2 = await snap();
        h = await handle('note-12');
        const [C] = await realDrag(a, h, [{ ...(await pt('.node[data-id="avatar-7"]', 0.5, 0.6)), probe: DRAG_STATE }]);
        const Cs = JSON.parse(C);
        want(Cs.bad && Cs.chip.includes(await a.eval(`nodeName(locate('box-1').n)`)) && Cs.chip.includes('锁定') && !Cs.line && !Cs.at, `锁定的容器：${JSON.stringify(Cs)}`);
        want(JSON.parse(await snap()).root === JSON.parse(s2).root, '放进锁定的容器改了布局');
        await prep(`setLock('box-1', false)`);
        want(JSON.parse(s1).root === JSON.parse(await snap()).root, '放进自己里面改了布局');
        // 画布上不能放：锁定 box-8，把 box-3 拖到 box-8 里的模块上
        await prep(`setLock('box-8', true)`);
        const s2c = await snap();
        h = await handle('box-3');
        await prep(`document.querySelector('.node[data-id="weather-14"]').scrollIntoView({ block: 'center' })`);
        const [Cc] = await realDrag(a, h, [{ ...(await pt('.node[data-id="weather-14"]', 0.5, 0.6)), probe: DRAG_STATE }]);
        const Ccs = JSON.parse(Cc);
        want(Ccs.bad && Ccs.chip.includes('锁定') && !Ccs.line && !Ccs.host.length && !Ccs.at, `画布上放进锁定的容器：${JSON.stringify(Ccs)}`);
        want(JSON.parse(await snap()).root === JSON.parse(s2c).root, '画布上放进锁定的容器改了布局');
        await prep(`setLock('box-8', false)`);
        // 原地不动的移动（比如放到后一个模块前面）不改布局、不进撤销
        const s2n = JSON.parse(await snap());
        await prep(`moveNode('note-12', 'todo-13', 'before'); moveNode('note-12', 'shortcuts-11', 'after')`);
        const s2n2 = JSON.parse(await snap());
        want(s2n2.root === s2n.root && s2n2.u === s2n.u, `原地不动也进了撤销：${s2n.u}→${s2n2.u}`);

        // D. 取消（Esc）：拖到能放的地方再取消
        await prep(`applyTheme(HBTheme.BUILTIN.find(t => t.id === 'night'))`);
        const s3 = await snap();
        h = await handle('note-12');
        const [D] = await realDrag(a, h, [{ ...(await pt('.node[data-id="weather-14"]', 0.92, 0.5)), probe: DRAG_STATE }], 'cancel');
        const Ds = JSON.parse(D);
        want(Ds.line && Ds.at, '取消前应该显示能放');
        want(!Ds.low.length, '深色主题下说明对比度不够：' + Ds.low.join('、'));
        const Dafter = JSON.parse(await a.eval(`JSON.stringify({ drag, dragging: document.querySelectorAll('.dragging').length, draggable: document.querySelectorAll('.node[draggable="true"]').length })`));
        const Ds2 = await st();
        want(!Ds2.chip && !Ds2.line && !Ds2.host.length && !Ds2.marks.length && Dafter.drag === null && !Dafter.dragging && !Dafter.draggable, `取消后状态没复原：${JSON.stringify([Ds2, Dafter])}`);
        const s3b = JSON.parse(await snap());
        want(s3b.root === JSON.parse(s3).root && s3b.u === JSON.parse(s3).u, '取消拖放改了布局或多了一步撤销');
        // 放在侧栏空白处：不能放
        const eh = await handle('note-12');
        const [E0, E] = await realDrag(a, eh, [{ ...(await pt('.node[data-id="weather-14"]', 0.92, 0.5)), probe: DRAG_STATE }, { ...(await pt('#side .tabs')), probe: DRAG_STATE }]);
        want(JSON.parse(E0).at, '测试前提不成立：先经过的地方应该能放');
        const Es = JSON.parse(E);
        want(!Es.chip && !Es.line && !Es.at, `拖到侧栏空白处应该不显示落点：${JSON.stringify(Es)}`);
        want(JSON.parse(await snap()).root === JSON.parse(s3).root, '放在侧栏空白处改了布局');
        // 放在结构树的搜索框里：不能放，也不会把模块 id 写进去
        await prep(`document.querySelector('#sideBody .tsearch').scrollIntoView({ block: 'center' })`);
        const [Q] = await realDrag(a, await handle('note-12'), [{ ...(await pt('#sideBody .tsearch')), probe: DRAG_STATE }]);
        const Qv = await a.eval(`document.querySelector('#sideBody .tsearch').value`);
        want(!JSON.parse(Q).at && Qv === '' && JSON.parse(await snap()).root === JSON.parse(s3).root, `放在搜索框里：${Q} 值「${Qv}」`);

        // F. 结构树 → 画布；G. 画布 → 结构树
        await prep(`selId = null; renderSide(); document.querySelector('#sideBody .tr[data-id="quote-18"]').scrollIntoView({ block: 'center' })`);
        const fromRow = await pt('#sideBody .tr[data-id="quote-18"]', 0.3, 0.5);
        await prep(`document.querySelector('.node[data-id="weather-14"]').scrollIntoView({ block: 'center' })`);
        const [F] = await realDrag(a, fromRow, [{ ...(await pt('.node[data-id="weather-14"]', 0.08, 0.5)), probe: DRAG_STATE }]);
        const Fs = JSON.parse(F);
        want(Fs.at && Fs.plan && await where('quote-18') === Fs.plan.host + '#' + Fs.plan.index, `从结构树拖到画布：${JSON.stringify(Fs)} → ${await where('quote-18')}`);
        h = await handle('note-12');
        await prep(`document.querySelector('#sideBody .tr[data-id="box-3"]').scrollIntoView({ block: 'center' })`);
        const [G] = await realDrag(a, h, [{ ...(await pt('#sideBody .tr[data-id="box-3"]', 0.4, 0.5)), probe: DRAG_STATE }]);
        const Gs = JSON.parse(G);
        want(Gs.chip.includes(await a.eval(`nodeName(locate('box-3').n)`)) && Gs.marks.includes('box-3:dz-in') && await where('note-12') === 'box-3#4', `从画布拖到结构树：${JSON.stringify(Gs)} → ${await where('note-12')}`);
        // 结构树里放到一行前后时，标出接收的容器那一行
        await prep(`document.querySelector('#sideBody .tr[data-id="todo-13"]').scrollIntoView({ block: 'center' })`);
        const fromRow2 = await pt('#sideBody .tr[data-id="todo-13"]', 0.3, 0.5);
        const [T] = await realDrag(a, fromRow2, [{ ...(await pt('#sideBody .tr[data-id="link-5"]', 0.4, 0.15)), probe: DRAG_STATE }], 'cancel');
        const Ts = JSON.parse(T);
        want(Ts.marks.includes('link-5:dz-before') && Ts.host.includes('box-3') && Ts.chip.includes(await a.eval(`nodeName(locate('box-3').n)`)), `结构树里放到行前面：${JSON.stringify(Ts)}`);

        // H. 点一下手柄、松在手柄外面（没拖起来）：模块不能一直处于可拖状态
        h = await handle('todo-13');
        const hr = JSON.parse(await a.eval(`JSON.stringify(document.querySelector('.node[data-id="todo-13"] > .tools .handle').getBoundingClientRect())`));
        const hx = Math.floor(hr.right - 0.6), hy = Math.round(hr.top + hr.height / 2); // 手柄最右边一像素，松手时移出 1 像素（不到拖动的距离）
        await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hx, y: hy });
        await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: hx, y: hy, button: 'left', buttons: 1, clickCount: 1 });
        await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: hx + 1, y: hy, button: 'left', buttons: 1 });
        await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: hx + 1, y: hy, button: 'left' });
        await sleep(100);
        want(await a.eval(`document.querySelector('.node[data-id="todo-13"]').draggable`) === false, '点了手柄松在外面后，模块一直可以拖');

        // I. 自由定位：拖到一半按 Esc，回到原处，不保存、不退出编辑
        await prep(`const n = locate('clock-9').n; n.lay.pos = 'abs'; n.lay.x = 40; n.lay.y = 40; commit()`);
        const s4 = JSON.parse(await snap());
        const fh = await handle('clock-9'); // 只是选中不应该多一步撤销（以前颜色面板会写一个空的 colors）
        await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fh.x, y: fh.y });
        await a.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: fh.x, y: fh.y, button: 'left', buttons: 1, clickCount: 1 });
        for (let k = 1; k <= 5; k++) await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fh.x + k * 12, y: fh.y + k * 8, button: 'left', buttons: 1 });
        const mid = JSON.parse(await a.eval(`JSON.stringify(locate('clock-9').n.lay)`));
        for (const type of ['keyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
        await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: fh.x + 90, y: fh.y + 60, button: 'left', buttons: 1 });
        await a.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: fh.x + 90, y: fh.y + 60, button: 'left' });
        await sleep(400);
        const endI = JSON.parse(await a.eval(`JSON.stringify({ lay: locate('clock-9').n.lay, editing, moving: document.querySelectorAll('.moving').length })`));
        const s4b = JSON.parse(await snap());
        want(mid.x !== 40, '测试前提不成立：自由拖动没有动');
        want(endI.lay.x === 40 && endI.lay.y === 40 && endI.editing && !endI.moving, `按 Esc 后：${JSON.stringify(endI)}`);
        want(s4b.root === s4.root && s4b.u === s4.u, `按 Esc 取消后布局变了或多了一步撤销：撤销 ${s4.u}→${s4b.u}，${s4b.root === s4.root ? '布局相同' : '不同：' + (() => { const x = s4.root, y = s4b.root; let i = 0; while (x[i] === y[i]) i++; return x.slice(i - 60, i + 60) + ' ⇒ ' + y.slice(i - 60, i + 60); })()}`);

        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'editor-width',
    desc: '编辑面板和画布宽度（HB-021）：每种窗口宽度下，编辑时是不是窄屏排列和不编辑时一致；窗口窄于 900 时面板自动收起成窄边，画布拿回宽度；收起 / 展开记在本机、刷新后保留、点过以后不再自动；收起时焦点不丢；预览宽度只改看到的宽度（不改配置、不进撤销、退出编辑恢复），放不下的宽度不能选，窗口变窄放不下时自动退出；面板里文字不小于 11.5 px；收起的窄边有名字、对比度够；窄窗口没有横向滚动',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const size = async (w, h = 800) => { await a.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await sleep2(350); };
      const ev = (js) => a.eval(`(async () => { ${js} })()`);
      const st = async () => JSON.parse(await a.eval(`JSON.stringify({ narrow: document.documentElement.classList.contains('narrow'), min: document.documentElement.classList.contains('side-min'),
        pageW: document.querySelector('#page').clientWidth, vw: document.documentElement.clientWidth, exp: document.querySelector('#sideMinBtn')?.getAttribute('aria-expanded'),
        bodyShown: !!document.querySelector('#sideBody')?.getClientRects().length, overX: document.documentElement.scrollWidth > innerWidth + 1,
        sig: [...document.querySelectorAll('#page .node')].slice(0, 40).map(n => { const cs = getComputedStyle(n); return cs.display + '/' + cs.gridTemplateColumns.split(' ').length + '/' + cs.flexDirection + '/' + cs.gridColumnStart + '-' + cs.gridColumnEnd; }).join(',') })`));
      const snap = () => a.eval(`(() => { flushSave(); return JSON.stringify({ L: JSON.stringify({ page, root }), u: undoStack.length }); })()`);
      // 等到条件成立（最多 3 秒）：窗口大小变化、计时器在整套测试一起跑时可能晚一些才到
      const until = async (js) => { for (let i = 0; i < 30; i++) { if (await a.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      try {
        await a.front();
        await ev(`localStorage.removeItem('hbSideMin')`);
        // A. 编辑时的窄屏排列和不编辑时一致；窄窗口自动收起
        for (const w of [1440, 1280, 1100, 1024, 900, 899, 768, 600]) {
          await size(w); await ev(`setEditing(false)`); await sleep2(300); const v = await st();
          await ev(`setEditing(true)`); await sleep2(450); const e = await st();
          want(v.narrow === e.narrow, `${w}：不编辑时${v.narrow ? '是' : '不是'}窄屏排列，编辑时${e.narrow ? '是' : '不是'}`);
          if (v.narrow === e.narrow) want(v.sig === e.sig, `${w}：编辑时容器的排列方式和不编辑时不一样`);
          const autoMin = w < 900;
          want(e.min === autoMin && e.exp === String(!autoMin) && e.bodyShown === !autoMin, `${w}：面板应该${autoMin ? '自动收起' : '展开'}：${JSON.stringify(e)}`);
          if (autoMin) want(e.pageW >= e.vw - 90, `${w}：收起后画布只有 ${e.pageW} px`);
          want(!e.overX, `${w}：编辑时有横向滚动`);
        }
        // B. 收起 / 展开：记在本机，不进配置和撤销；刷新后保留；点过以后不再自动
        await size(1280); await ev(`setEditing(true)`); await sleep2(300);
        const s0 = JSON.parse(await snap());
        const btn = await a.eval(`(() => { const r = document.querySelector('#sideMinBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
        for (const type of ['mousePressed', 'mouseReleased']) await a.send('Input.dispatchMouseEvent', { type, x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
        await sleep2(350);
        const B1 = await st(), s1 = JSON.parse(await snap());
        want(B1.min && B1.exp === 'false' && !B1.bodyShown, `点收起后：${JSON.stringify(B1)}`);
        want(await a.eval(`localStorage.getItem('hbSideMin')`) === '1', '收起没有记在本机');
        want(s1.L === s0.L && s1.u === s0.u, '收起面板改了配置或多了一步撤销');
        want(B1.pageW > 1150, `收起后画布只有 ${B1.pageW} px`);
        await a.reload(); await inPage(a, `await __hbWaitReady(); return 1`); await a.front();
        await ev(`setEditing(true)`); await sleep2(350);
        want(await until(`document.documentElement.classList.contains('side-min')`), '刷新后没有保持收起');
        await ev(`document.querySelector('#sideMinBtn').click()`); await sleep2(300);
        await size(768);
        const B2 = await st();
        want(!B2.min && await a.eval(`localStorage.getItem('hbSideMin')`) === '0', `点过展开以后，窗口变窄不应该再自动收起：${JSON.stringify(B2)}`);
        await ev(`setEditing(false)`); await sleep2(250); await ev(`setEditing(true)`); await sleep2(350);
        want(!(await st()).min, '点过展开以后，在窄窗口里重新进入编辑时又自动收起了');
        // 收起时焦点在面板内容里 → 移到展开按钮
        await ev(`localStorage.removeItem('hbSideMin'); sideMinPref = null`); await size(1280); await ev(`tab = 'block'; selId = null; renderSide(); await new Promise(r => setTimeout(r, 100)); document.querySelector('#sideBody .tsearch').focus()`);
        await size(800);
        want(await until(`document.activeElement?.id === 'sideMinBtn'`), `自动收起后焦点在 ${await a.eval(`document.activeElement?.tagName + '.' + document.activeElement?.className`)}`);
        // 窄边：名字、对比度（浅色、夜间）
        for (const th of ['default', 'night']) {
          await ev(`applyTheme(HBTheme.BUILTIN.find(t => t.id === '${th}')); await new Promise(r => setTimeout(r, 400)); document.getAnimations().forEach(x => x.finish())`);
          const un = await a.eval(`JSON.stringify(__hbA11y.unnamed(document.querySelector('#side')))`), low = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('#side')))`);
          want(un === '[]', `${th}：收起的窄边有没有名字的控件：${un}`);
          want(low === '[]', `${th}：收起的窄边对比度不够：${low}`);
        }
        await ev(`applyTheme(HBTheme.BUILTIN.find(t => t.id === 'default'))`);

        // C. 预览宽度
        await ev(`setSideMin(false)`); await size(1280); await ev(`selId = null; tab = 'page'; renderSide()`); await sleep2(300);
        const s2 = JSON.parse(await snap());
        const opts = JSON.parse(await a.eval(`JSON.stringify([...document.querySelectorAll('.pvw button')].map(b => [b.textContent, b.disabled, b.getAttribute('aria-pressed')]))`));
        want(opts.length === 4 && opts[0][2] === 'true' && opts.every(o => !o[1]), `1280 展开时预览宽度选项：${JSON.stringify(opts)}`);
        const note0 = await a.eval(`document.querySelector('.pvnote').textContent`);
        await ev(`setEditing(false)`); await sleep2(300); const viewW = await a.eval(`document.querySelector('#page').clientWidth`); await ev(`setEditing(true); selId = null; tab = 'page'; renderSide()`); await sleep2(300);
        want(note0.includes(String(viewW)), `说明里的实际宽度「${note0}」和不编辑时的 ${viewW} px 不一致`);
        for (const [w, nar] of [[600, true], [900, false], [390, true]]) {
          await ev(`[...document.querySelectorAll('.pvw button')].find(b => b.textContent === '${w}').click()`); await sleep2(250);
          const P = await st();
          want(P.pageW === w && P.narrow === nar, `预览 ${w}：画布 ${P.pageW} px，${P.narrow ? '' : '不'}是窄屏排列`);
          want(await a.eval(`[...document.querySelectorAll('.pvw button')].find(b => b.textContent === '${w}').getAttribute('aria-pressed')`) === 'true', `预览 ${w} 的按钮没有按下状态`);
        }
        const s3 = JSON.parse(await snap());
        want(s3.L === s2.L && s3.u === s2.u, '预览改了配置或多了一步撤销');
        await ev(`setEditing(false)`); await sleep2(300);
        await until(`!document.documentElement.classList.contains('narrow')`);
        const P2 = await st();
        want(P2.pageW === viewW && !P2.narrow && !(await a.eval(`document.documentElement.classList.contains('pv-narrow')`)), `退出编辑后预览没恢复：${JSON.stringify(P2)}`);
        // 放不下的宽度不能选；窗口变窄放不下时自动退出预览
        await size(1100); await ev(`setEditing(true); setSideMin(false); selId = null; tab = 'page'; renderSide()`); await sleep2(300);
        const d = JSON.parse(await a.eval(`JSON.stringify([...document.querySelectorAll('.pvw button')].map(b => [b.textContent, b.disabled, b.title]))`));
        want(d.find(x => x[0] === '900')?.[1] === true && d.find(x => x[0] === '900')[2] && d.find(x => x[0] === '600')?.[1] === false, `1100 展开时 900 应该不能选并说明原因：${JSON.stringify(d)}`);
        await size(1280); await ev(`setPreview(900)`); await sleep2(200);
        await size(1100); await sleep2(400);
        await until(`!pvWidth && document.querySelector('.toast')`);
        const F = await st();
        want(!(await a.eval(`pvWidth`)) && F.narrow === false && F.pageW > 600, `窗口变窄放不下 900 时应该退出预览：${JSON.stringify(F)}`);
        want(/放不下/.test(await a.eval(`document.querySelector('.toast')?.textContent || ''`)), '自动退出预览时没有提示');

        // D. 面板文字不小于 11.5 px（主题缩略图除外）
        await size(1280); await ev(`setSideMin(false)`);
        for (const t of ['page', 'block', 'colors', 'more', 'sel']) {
          const small = await a.eval(`(async () => {
            if ('${t}' === 'sel') select('weather-14'); else { selId = null; tab = '${t}'; renderSide(); }
            await new Promise(r => setTimeout(r, 300)); document.getAnimations().forEach(x => x.finish());
            const out = []; const w = document.createTreeWalker(document.querySelector('#side'), NodeFilter.SHOW_TEXT); let n;
            while ((n = w.nextNode())) { const e = n.parentElement; if (!n.textContent.trim() || !e.getClientRects().length || e.closest('.tp')) continue; const fs = parseFloat(getComputedStyle(e).fontSize); if (fs < 11.5) out.push(e.tagName.toLowerCase() + '「' + n.textContent.trim().slice(0, 10) + '」' + fs); }
            return JSON.stringify(out.slice(0, 5));
          })()`);
          want(small === '[]', `${t}：面板里有小于 11.5 px 的字：${small}`);
        }

        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false }).catch(() => {}); await a.close(); }
    },
  },
  {
    name: 'multi-select',
    desc: '多选和批量操作（HB-022）：Shift 点画布 / 结构树、Shift+回车加选；不能跨容器多选；包进新容器、复制、删除（含删除键）、锁定、隐藏、对齐、占几列、粘贴样式每个都是一步撤销，撤销后和原来完全一样；有一个被锁挡住就整批不做；复制样式只带外观（⌥⌘C / ⌥⌘V）；Esc 先结束多选、再按才退出编辑；多选面板的名字、对比度、字号',
    async run(b, origin) {
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const ev = (js) => a.eval(`(async () => { ${js} })()`);
      const J = async (js) => JSON.parse(await a.eval(`JSON.stringify((() => { ${js} })())`));
      const snap = () => J(`flushSave(); return { L: JSON.stringify(root), u: undoStack.length }`);
      const kids = (id) => J(`return locate('${id}').n.kids.map(k => k.id)`);
      const pt = (sel) => J(`const e = document.querySelector(${JSON.stringify(sel)}); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: Math.round(r.left + 8), y: Math.round(r.top + 8) }`); // 模块的左上角（内边距里），避开模块里能点的东西
      const click = async (sel, mods = 0) => { const p = await pt(sel); await sleep2(80); for (const type of ['mousePressed', 'mouseReleased']) await a.send('Input.dispatchMouseEvent', { type, x: p.x, y: p.y, button: 'left', clickCount: 1, modifiers: mods }); await sleep2(150); };
      const key = async (k, code, vk, mods = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); await sleep2(150); };
      const SHIFT = 8, ALT = 1, CMD = process.platform === 'darwin' ? 4 : 2;
      // 一次批量操作：只多一步撤销，撤销后和原来完全一样
      const oneStep = async (label, act, check) => {
        const s0 = await snap(); await act(); await sleep2(150); const s1 = await snap();
        want(s1.u === s0.u + 1, `${label}：撤销 ${s0.u} → ${s1.u}，应该正好多一步`);
        if (check) await check();
        await ev(`undo()`); await sleep2(150);
        want((await snap()).L === s0.L, `${label}：撤销后和原来不一样`);
      };
      const reselect = async () => { await ev(`select('note-12')`); await sleep2(100); await click('.node[data-id="todo-13"]', SHIFT); await click('.node[data-id="weather-14"]', SHIFT); };
      const btn = (txt) => ev(`[...document.querySelectorAll('#sideBody .mbtns .b, #sideBody .btns .b')].find(b => b.textContent.trim() === ${JSON.stringify(txt)}).click()`);
      try {
        await a.front();
        await ev(`setEditing(true)`); await sleep2(300);
        // A. Shift 点画布多选
        await click('.node[data-id="note-12"]');
        await click('.node[data-id="todo-13"]', SHIFT);
        await click('.node[data-id="weather-14"]', SHIFT);
        const A = await J(`return { multi, msel: [...document.querySelectorAll('.node.msel')].map(x => x.dataset.id), ol: (() => { document.getAnimations().forEach(x => x.finish()); const c = getComputedStyle(document.querySelector('.node.msel:not(.sel)')); return [c.outlineStyle, c.outlineWidth, c.outlineColor === getComputedStyle(document.querySelector('.node.sel')).outlineColor].join(); })(), head: document.querySelector('#sideBody .selhead.multi')?.textContent || '',
          rows: [...document.querySelectorAll('#sideBody .tr[aria-selected="true"]')].map(x => x.dataset.id), ms: document.querySelector('#sideBody .tree')?.getAttribute('aria-multiselectable') }`);
        want(A.multi.join() === 'note-12,todo-13,weather-14' && A.msel.length === 3 && A.ol === 'dashed,2px,true' && A.head.includes('3') && A.rows.length === 3 && A.ms === 'true', `Shift 点多选：${JSON.stringify(A)}`);
        // 跨容器：不加，提示
        await click('.node[data-id="clock-27"]', SHIFT);
        want((await J(`return multi`)).join() === 'note-12,todo-13,weather-14', '跨容器多选没有被拒绝');
        want(/同一个容器/.test(await a.eval(`document.querySelector('.toast')?.textContent || ''`)), '跨容器多选没有提示');
        // Shift 再点一次取消
        await click('.node[data-id="todo-13"]', SHIFT);
        want((await J(`return multi`)).join() === 'note-12,weather-14', 'Shift 再点没有取消');
        await click('.node[data-id="todo-13"]', SHIFT);
        // 名字、对比度、字号（浅色、夜间）
        for (const th of ['default', 'night']) {
          await ev(`applyTheme(HBTheme.BUILTIN.find(t => t.id === '${th}')); await new Promise(r => setTimeout(r, 400)); document.getAnimations().forEach(x => x.finish())`);
          const un = await a.eval(`JSON.stringify(__hbA11y.unnamed(document.querySelector('#sideBody')))`), low = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('#sideBody')))`);
          want(un === '[]', `${th}：多选面板有没有名字的控件：${un}`);
          want(low === '[]', `${th}：多选面板对比度不够：${low}`);
        }
        const small = await a.eval(`JSON.stringify([...document.querySelectorAll('#sideBody .selhead.multi, #sideBody .mlist, #sideBody .mbtns, #sideBody .seg')].flatMap(e => [e, ...e.querySelectorAll('*')]).filter(e => e.childNodes[0]?.nodeType === 3 && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 11.5).map(e => e.textContent.trim().slice(0, 8)))`);
        want(small === '[]', '多选面板有小于 11.5 px 的字：' + small);
        await ev(`applyTheme(HBTheme.BUILTIN.find(t => t.id === 'default'))`); await sleep2(200);
        // applyTheme 是一步撤销，下面从这里开始比较
        await reselect();

        // B. 包进新容器
        await oneStep('包进新容器', () => btn('包进新容器'), async () => {
          const k = await kids('box-8'), g = k[3];
          want(k.indexOf('note-12') < 0 && (await kids(g)).join() === 'note-12,todo-13,weather-14', `分组后：主体 ${k}，新容器 ${await kids(g)}`);
        });
        await reselect();
        // C. 复制
        const n0 = (await kids('box-8')).length;
        await oneStep('复制', () => btn('复制'), async () => {
          const k = await kids('box-8');
          want(k.length === n0 + 3 && k.slice(3, 6).join() === 'note-12,todo-13,weather-14' && k.slice(6, 9).every(x => !/^(note-12|todo-13|weather-14)$/.test(x)), `复制后：${k.slice(2, 10)}`);
          want((await J(`return HBTree.duplicateIds(root).length`)) === 0, '复制后有重复的 id');
          want((await J(`return multi.length`)) === 3, '复制后应该选中 3 个副本');
        });
        await reselect();
        // D. 对齐、占几列、隐藏、锁定
        await oneStep('对齐', () => ev(`batch('self:center')`), async () => want((await J(`return ['note-12','todo-13','weather-14'].map(id => locate(id).n.lay.self)`)).every(x => x === 'center'), '对齐没有改到每一个'));
        await reselect();
        await oneStep('占几列', () => ev(`[...document.querySelectorAll('#sideBody .seg[aria-label="占几列"] button')].find(b => b.textContent === '4').click()`), async () => want((await J(`return ['note-12','todo-13','weather-14'].map(id => locate(id).n.lay.span)`)).every(x => x === 4), '占几列没有改到每一个'));
        await reselect();
        await oneStep('隐藏', () => btn('隐藏'), async () => want((await J(`return ['note-12','todo-13','weather-14'].every(id => locate(id).n.lay.hide)`)), '隐藏没有改到每一个'));
        await reselect();
        await oneStep('锁定', () => btn('锁定'), async () => want((await J(`return ['note-12','todo-13','weather-14'].every(id => locate(id).n.lay.lock === true)`)), '锁定没有改到每一个'));
        await reselect();
        // E. 有一个被锁：分组、删除、删除键都整批不做
        await ev(`locate('todo-13').n.lay.lock = true; commit()`); await sleep2(150); await reselect();
        const s5 = await snap();
        await btn('包进新容器'); await btn('删除'); await key('Delete', 'Delete', 46);
        const s5b = await snap();
        want(s5b.L === s5.L && s5b.u === s5.u, '有一个锁定的模块时，批量分组 / 删除还是改了布局');
        want(/解锁/.test(await a.eval(`document.querySelector('.toast')?.textContent || ''`)), '被锁挡住时提示里没有「解锁」');
        await ev(`undo()`); await sleep2(150); await reselect();
        // 撤销以后多选里的模块不存在了：结束多选，不报错
        await reselect(); await btn('复制'); await sleep2(150);
        want((await J(`return multi.length`)) === 3, '复制后应该选中 3 个副本（撤销前）');
        await ev(`undo()`); await sleep2(150);
        const P = await J(`return { multi: multi.length, panel: !!document.querySelector('#sideBody .selhead.multi'), msel: document.querySelectorAll('.node.msel').length }`);
        want(P.multi === 0 && !P.panel && P.msel === 0, '撤销后多选里的模块不存在了，应该结束多选：' + JSON.stringify(P));
        await reselect();
        // F. 删除键
        await oneStep('删除键', () => key('Delete', 'Delete', 46), async () => {
          const k = await kids('box-8');
          want(!k.includes('note-12') && !k.includes('todo-13') && !k.includes('weather-14'), '删除键没有删掉多选的模块');
        });
        // G. 复制样式 / 粘贴样式（快捷键）
        await ev(`const w = locate('weather-14').n; w.colors = { '--card': '#223344' }; w.lay.p = [5, 6, 7, 8]; commit()`); await sleep2(150);
        await ev(`select('weather-14')`); await sleep2(100);
        await key('ç', 'KeyC', 67, ALT | CMD);
        want(/样式/.test(await a.eval(`document.querySelector('.toast')?.textContent || ''`)) && await a.eval(`!!styleClip`), '⌥⌘C 没有复制样式');
        await ev(`const n = locate('note-12').n; n.lay.card = false; n.lay.span = 5; n.lay.m = [1, 1, 1, 1]; commit()`); await sleep2(150);
        await ev(`select('note-12')`); await sleep2(100); await click('.node[data-id="todo-13"]', SHIFT);
        const lowP = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('#sideBody')))`);
        want(lowP === '[]' && await a.eval(`!!document.querySelector('#sideBody .mbtns .b svg') && [...document.querySelectorAll('#sideBody .b')].some(b => b.textContent.trim() === '粘贴样式')`), '复制样式后多选面板应该有「粘贴样式」按钮且对比度够：' + lowP);
        await oneStep('粘贴样式', () => key('√', 'KeyV', 86, ALT | CMD), async () => {
          const R = await J(`return ['note-12', 'todo-13'].map(id => { const n = locate(id).n; return { card: n.lay.card, p: n.lay.p, c: n.colors?.['--card'], span: n.lay.span, m: n.lay.m }; })`);
          want(R.every(x => x.card === true && JSON.stringify(x.p) === '[5,6,7,8]' && x.c === '#223344'), '粘贴样式没有贴到每一个：' + JSON.stringify(R));
          want(R[0].span === 5 && JSON.stringify(R[0].m) === '[1,1,1,1]', '粘贴样式改了占几列或外边距：' + JSON.stringify(R[0]));
        });
        // H. 结构树：Shift+回车加选；Esc 先结束多选再退出编辑
        await ev(`select('note-12'); await new Promise(r => setTimeout(r, 100)); document.querySelector('#sideBody .tr[data-id="todo-13"]').focus()`);
        await key('Enter', 'Enter', 13, SHIFT);
        want((await J(`return multi`)).join() === 'note-12,todo-13', 'Shift+回车没有加选');
        await ev(`document.activeElement?.blur()`);
        await key('Escape', 'Escape', 27);
        const H1 = await J(`return { multi: multi.length, editing }`);
        want(H1.multi === 0 && H1.editing, `第一次 Esc 应该只结束多选：${JSON.stringify(H1)}`);
        await key('Escape', 'Escape', 27);
        want(!(await J(`return editing`)), '第二次 Esc 应该退出编辑');

        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'day-night',
    desc: '日夜主题规则（HB-023）：默认关闭、打开前不换；跟随系统深浅色时系统变深就换（编辑时先不换，退出后再换）；「换回来」后刷新也不再换（手动覆盖保留到下一次切换）；按时间到点自动换、打开时时段变了先换好再画；规则里选我的主题存副本，删了主题照样能用；两个标签页同时到点只换一次、没有冲突副本；坏数据读成关闭；每次切换一步撤销；面板名字、对比度',
    async run(b, origin) {
      const seed = typical();
      seed.local.myThemes = [{ kind: 'theme', v: 1, id: 'u-mine', name: '我的深色', tokens: { mode: 'dark', accent: '#e57f3a', font: 'mono', radius: 6 }, at: 1 }];
      const { page: a } = await openHomebase(b, origin, { seed });
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const J = async (p, js) => JSON.parse(await p.eval(`JSON.stringify((() => { ${js} })())`));
      const until = async (p, js, ms = 4000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.eval(`!!(() => { ${js} })()`)) return true; await sleep2(100); } return false; };
      // 假时钟：Date / Date.now 加上 localStorage 里的偏移，刷新后还在
      const CLOCK = `(() => { const R = Date; window.__RealDate = R; const off = () => +(localStorage.getItem('__hbClockOff') || 0);
        class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off()); } static now() { return R.now() + off(); } }
        window.Date = D; })();`;
      // 时钟只往前走（每一步换到后面的一天）：往回拨会让保存时间倒退，同步会把它当成冲突
      const setClock = (p, day, h, m, sec = 0) => p.eval(`localStorage.setItem('__hbClockOff', String(new __RealDate(2027, 5, ${day}, ${h}, ${m}, ${sec}).getTime() - __RealDate.now()))`);
      const dark = (p, on) => p.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: on ? 'dark' : 'light' }] });
      const st = (p) => J(p, `flushSave(); return { mode: page.mode, accent: page.accent, font: page.font, rule: page.dayNight ?? null, u: undoStack.length,
        stored: __hbMock.local.layout.page.dayNight ?? null, smode: __hbMock.local.layout.page.mode, toast: document.querySelector('.toast')?.textContent || '' }`);
      const fld = (label) => `[...document.querySelectorAll('#sideBody .f')].find(f => f.firstElementChild?.textContent === ${JSON.stringify(label)})`;
      const openTheme = (p) => p.eval(`(async () => { if (!editing) setEditing(true); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 200)); })()`);
      try {
        await a.addInit(CLOCK); await dark(a, false);
        await openHomebase(b, origin, { page: a }); await a.front();
        // A. 默认关闭：夜里打开、系统深色，都不换
        await setClock(a, 1, 21, 0); await dark(a, true); await sleep2(300);
        await a.eval(`document.dispatchEvent(new Event('visibilitychange'))`); await sleep2(200);
        let S = await st(a);
        want(S.mode === 'tint' && S.rule === null && S.stored === null, '规则默认应该关闭、不写进布局：' + JSON.stringify(S));
        await dark(a, false);
        // B. 打开规则（跟随系统，现在浅色 → 白天 → 默认主题），一步撤销
        await setClock(a, 2, 12, 0);
        await openTheme(a);
        const u0 = (await st(a)).u;
        await a.eval(`${fld('自动切换主题')}.querySelector('.sw').click()`); await sleep2(400);
        S = await st(a);
        want(S.rule?.on === true && S.rule.by === 'system' && S.rule.last === 'day' && S.mode === 'tint' && S.u === u0 + 1, '打开规则：' + JSON.stringify(S));
        const ui = await J(a, `return { by: !!${fld('按什么切换')}, day: ${fld('白天用')}?.querySelector('select').value, night: ${fld('夜间用')}?.querySelector('select').value, note: document.querySelector('#sideBody .dnnote')?.textContent }`);
        want(ui.by && ui.day === 'default' && ui.night === 'night' && /白天/.test(ui.note), '规则面板：' + JSON.stringify(ui));
        for (const th of [false, true]) {
          await dark(a, th); await sleep2(250);
          const un = await a.eval(`JSON.stringify(__hbA11y.unnamed(document.querySelector('#sideBody')))`), low = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('#sideBody')))`);
          want(un === '[]' && low === '[]', `规则面板（系统${th ? '深' : '浅'}色）名字 / 对比度：${un} ${low}`);
        }
        // C. 编辑时系统变深：先不换；退出编辑后换成夜间主题，提示里有「换回来」，一步撤销
        S = await st(a);
        want(S.mode === 'tint', '编辑时不应该自动换主题：' + S.mode);
        const u1 = S.u;
        await a.eval(`setEditing(false)`);
        want(await until(a, `return page.mode === 'dark'`), '退出编辑后应该换成夜间主题');
        S = await st(a);
        want(S.rule.last === 'night' && S.smode === 'dark' && /夜间主题/.test(S.toast) && /换回来/.test(S.toast) && S.u === u1 + 1, '换成夜间：' + JSON.stringify(S));
        // 「换回来」：主题回来，刷新后也不再换
        await a.eval(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '换回来').click()`); await sleep2(300);
        S = await st(a); want(S.mode === 'tint' && S.rule.last === 'night', '换回来：' + JSON.stringify(S));
        await openHomebase(b, origin, { page: a }); await dark(a, true); await sleep2(300);
        S = await st(a); want(S.mode === 'tint', '换回来以后刷新又被换掉了（手动覆盖没保留）');
        // 系统变浅 → 白天 → 换回默认；再变深 → 夜间
        await dark(a, false); want(await until(a, `return page.dayNight.last === 'day'`), '系统变浅后应该记成白天');
        await dark(a, true); want(await until(a, `return page.mode === 'dark'`), '系统再变深应该换成夜间主题');
        // D. 按时间；夜间选我的主题（存副本）；18:59:58 打开，到 19:00 自动换
        await dark(a, false); await setClock(a, 3, 12, 0); await openTheme(a);
        await a.eval(`[...${fld('按什么切换')}.querySelectorAll('button')].find(x => x.textContent === '时间').click()`); await sleep2(400);
        await a.eval(`const s = ${fld('夜间用')}.querySelector('select'); s.value = 'u-mine'; s.dispatchEvent(new Event('change'))`); await sleep2(300);
        S = await st(a);
        want(S.rule.by === 'time' && S.rule.night?.id === 'u-mine' && S.rule.night.tokens?.accent === '#e57f3a' && S.mode === 'tint' && S.rule.last === 'day', '按时间、夜间用我的主题：' + JSON.stringify(S.rule));
        want(!!(await a.eval(`!!${fld('白天从')}?.querySelector('input[type=time]')?.getAttribute('aria-label')`)), '时间输入框没有名字');
        // 删掉我的主题：规则里的副本照样能用
        await a.eval(`delMyTheme('u-mine')`); await sleep2(200); await openTheme(a);
        const opt = await a.eval(`${fld('夜间用')}.querySelector('select').selectedOptions[0]?.textContent`);
        want(opt === '我的深色', '删掉我的主题后，规则里应该还显示它的名字：' + opt);
        await setClock(a, 3, 18, 59, 57); await a.eval(`setEditing(false)`);
        // 第二个标签页：两边同时到点，只换一次、没有冲突副本
        const { page: c } = await openHomebase(b, origin, { context: a.ctx }); await c.addInit(CLOCK); await openHomebase(b, origin, { page: c });
        await a.front();
        want(await until(a, `return page.font === 'mono'`, 6000), '19:00 到了没有自动换成夜间主题（我的主题）');
        await sleep2(1200);
        S = await st(a); const C = await st(c);
        want(S.accent === '#e57f3a' && S.rule.last === 'night' && C.accent === '#e57f3a', `到点换成我的主题：a ${S.accent}，c ${C.accent}`);
        want(await a.eval(`(__hbMock.local.layoutConflicts || []).length`) === 0, '两个标签页同时切换产生了冲突副本');
        await c.close({ keepContext: true });
        // E. 打开时时段变了：先换好再画（第一屏就是新主题）
        await a.eval(`page.dayNight.last = 'night'; page.dayNight.day = 'paper'; commit(); flushSave()`);
        await setClock(a, 4, 8, 0);
        await openHomebase(b, origin, { page: a });
        S = await st(a);
        want(S.rule.last === 'day' && S.font === 'serif' && S.smode === 'tint' && /白天主题/.test(S.toast), '打开时应该换成白天主题：' + JSON.stringify({ last: S.rule.last, font: S.font, toast: S.toast }));
        // F. 坏数据：读成关闭，不报错
        await a.eval(`const L = __hbMock.local.layout; L.page.dayNight = { on: 'yes', by: 'moon', dayAt: 'x', day: { tokens: { evil: 1 } }, night: 42 }; L.savedAt = Date.now(); chrome.storage.local.set({ layout: L })`);
        await openHomebase(b, origin, { page: a });
        S = await st(a);
        want(S.rule && S.rule.on === false && S.rule.by === 'system' && S.rule.day === 'default' && S.rule.night === 'night', '坏数据应该读成关闭：' + JSON.stringify(S.rule));
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
        return fails;
      } finally { await a.close(); }
    },
  },
  {
    name: 'spaces-migrate',
    desc: '工作空间迁移（HB-024）：旧用户的布局变成默认空间，节点 id 和内容不变、存一份原样的回退备份、刷新后不再迁移；全新安装第一次打开不写存储、第一次改动时一起写；v1 / v2 旧格式也能迁移；索引坏了原样备份并重建；退回旧版本写过布局后再打开不出问题；完整备份带空间，导入旧备份时空间不变、导入带空间的备份整个换掉、撤销导入换回来',
    async run(b, origin) {
      const fails = [];
      const want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const L = (p) => p.eval(`JSON.stringify(__hbMock.local)`).then(JSON.parse);
      const ids = (n, out = []) => { out.push(n.id + ':' + n.type); (n.kids || []).forEach(k => ids(k, out)); return out; };
      // A. 旧用户
      const seed = typical(), orig = JSON.parse(JSON.stringify(seed.local.layout));
      const { page: a } = await openHomebase(b, origin, { seed });
      try {
        await sleep2(300);
        let st = await L(a);
        want(st.spaces?.v === 1 && st.spaces.active === 'default' && st.spaces.list?.length === 1 && st.spaces.list[0].id === 'default' && st.spaces.list[0].name === '' && JSON.stringify(st.spaces.data) === '{}', '迁移后的索引：' + JSON.stringify(st.spaces));
        want(JSON.stringify(st.layoutV4Backup?.layout) === JSON.stringify(orig), '回退备份应该是迁移前原样的布局');
        want(JSON.stringify(ids(st.layout.root)) === JSON.stringify(ids(orig.root)), '迁移后节点 id 变了');
        want(JSON.stringify(st.layout.root) === JSON.stringify(orig.root) && JSON.stringify(st.layout.page) === JSON.stringify(orig.page), '迁移改了布局内容');
        const at0 = st.layoutV4Backup?.at;
        // 刷新：不再迁移；改一下：布局带上空间 id
        await openHomebase(b, origin, { page: a }); await sleep2(300);
        st = await L(a);
        want(st.layoutV4Backup?.at === at0 && st.spaces.list.length === 1, '刷新后又迁移了一次');
        await inPage(a, `H.type('迁移后写的'); flushSave();`); await sleep2(200);
        st = await L(a);
        want(st.layout.space === 'default' && has(st.layout, '迁移后写的'), '保存的布局应该带 space: default');
        // B. 退回旧版本：旧版本写布局时没有 space，也不认识 spaces
        await a.eval(`(async () => { const l = __hbMock.local.layout; delete l.space; l.root.kids[1].kids.find(k => k.type === 'note').text = '旧版本写的'; l.savedAt = Date.now(); await chrome.storage.local.set({ layout: l }); })()`);
        await openHomebase(b, origin, { page: a }); await sleep2(300);
        st = await L(a);
        want(await inPage(a, `return H.note().text`) === '旧版本写的' && st.spaces.list.length === 1 && st.spaces.active === 'default' && !(st.layoutConflicts || []).length, '退回旧版本写过布局后再打开：' + JSON.stringify({ n: st.spaces.list.length, c: (st.layoutConflicts || []).length }));
        // C. 完整备份带空间；导入旧备份时空间不变；导入带两个空间的备份整个换掉；撤销导入换回来
        const file = JSON.parse(await inPage(a, `return await H.exportNow();`));
        want(file.spaces?.active === 'default' && file.spaces.list?.length === 1 && !('layoutV4Backup' in file) && !('spacesBroken' in file), '完整备份里应该有空间、没有回退备份：' + JSON.stringify(Object.keys(file)));
        const old = { ...file }; delete old.spaces; old.root = JSON.parse(JSON.stringify(old.root)); old.root.kids[1].kids.find(k => k.type === 'note').text = '旧备份';
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(old))})`); await sleep2(200);
        st = await L(a);
        want(has(st.layout, '旧备份') && JSON.stringify(st.spaces.list.map(x => x.id)) === '["default"]', '导入旧备份后空间应该不变');
        const two = JSON.parse(JSON.stringify(file));
        two.spaces = { v: 1, active: 'work', list: [{ id: 'default', name: '' }, { id: 'work', name: '工作' }], data: { default: { v: 4, page: file.page, root: file.root } } };
        two.root.kids[1].kids.find(k => k.type === 'note').text = '工作空间的便签';
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(two))})`); await sleep2(200);
        st = await L(a);
        want(st.spaces.active === 'work' && st.spaces.list.length === 2 && st.layout.space === 'work' && has(st.layout, '工作空间的便签') && !!st.spaces.data.default?.root, '导入带空间的备份：' + JSON.stringify({ a: st.spaces.active, n: st.spaces.list.length, s: st.layout.space }));
        await a.eval(`undoImport()`); await sleep2(400);
        st = await L(a);
        want(st.spaces.active === 'default' && st.spaces.list.length === 1 && has(st.layout, '旧备份') && st.layout.space === 'default', '撤销导入后空间应该换回来：' + JSON.stringify({ a: st.spaces.active, n: st.spaces.list.length }));
        // 有两个空间时导入旧备份：只换当前空间，另一个空间还在
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(two))})`); await sleep2(200);
        old.root.kids[1].kids.find(k => k.type === 'note').text = '旧备份二';
        await inPage(a, `await H.importText(${JSON.stringify(JSON.stringify(old))})`); await sleep2(200);
        st = await L(a);
        want(st.spaces.active === 'work' && st.spaces.list.length === 2 && !!st.spaces.data.default?.root && has(st.layout, '旧备份二') && st.layout.space === 'work', '有两个空间时导入旧备份，应该只换当前空间：' + JSON.stringify({ a: st.spaces.active, n: st.spaces.list.length, d: Object.keys(st.spaces.data) }));
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
      } finally { await a.close(); }
      // D. 全新安装：第一次打开不写存储；第一次改动时布局和索引一起写
      const { page: f } = await openHomebase(b, origin, { seed: {} });
      try {
        await sleep2(400);
        let st = await L(f);
        // 有「最常访问」时第一次打开就会填进网站并保存（以前就这样）：这时布局和索引要一起写；没有要备份的旧布局
        want(!st.layoutV4Backup && (!st.layout || (st.layout.space === 'default' && st.spaces?.active === 'default')), '全新安装第一次打开：' + JSON.stringify({ keys: Object.keys(st), s: st.layout?.space, sp: st.spaces?.active }));
        await f.eval(`page.title = '第一次'; save(); flushSave()`); await sleep2(200);
        st = await L(f);
        want(st.layout?.space === 'default' && st.spaces?.active === 'default' && !st.layoutV4Backup, '全新安装第一次改动后：' + JSON.stringify({ s: st.layout?.space, sp: st.spaces?.active, b: !!st.layoutV4Backup }));
      } finally { await f.close(); }
      // E. v1 / v2 旧格式，以及坏掉的索引
      for (const [name, extra] of [['v2-blocks', {}], ['v1-cfg', {}], ['v4-typical', { spaces: 'garbage' }], ['v4-typical', { spaces: { v: 1, active: 'default', list: [{ id: 'default' }, { id: 'BAD ID' }], data: { lost: 'nope' } } }]]) {
        const fx = JSON.parse(readFileSync(join(FIX, name + '.json'), 'utf8')).seed;
        Object.assign(fx.local, extra);
        const { page: p } = await openHomebase(b, origin, { seed: fx });
        try {
          await sleep2(500);
          const st = await L(p), label = name + (extra.spaces ? '（坏索引）' : '');
          // 布局在启动时只有需要转换格式（v1、v2）才重新保存，这时带上空间 id；v4 的布局等第一次改动时再带
          want(st.spaces?.active === 'default' && st.spaces.list?.length === 1 && st.layout?.root && (st.layout.space ?? 'default') === 'default', `${label} 迁移后：` + JSON.stringify({ sp: st.spaces, s: st.layout?.space }));
          if (name !== 'v4-typical') want(st.layout.space === 'default', `${label}：转换格式后保存的布局应该带空间 id`);
          if (extra.spaces) want(JSON.stringify(st.spacesBroken?.spaces) === JSON.stringify(extra.spaces), `${label}：坏的索引应该原样存进 spacesBroken`);
          else if (name === 'v1-cfg') want(!!st.cfg && !st.layoutV4Backup, 'v1-cfg：第一版的 cfg 不删（不用另外备份）');
          else want(!!st.layoutV4Backup?.layout?.blocks, `${label}：回退备份应该是原样的旧格式布局`);
          const errs = p.errors.filter(x => !/favicon|404/.test(x));
          if (errs.length) fails.push(`${label} 页面报错：` + errs.slice(0, 2).join('；'));
        } finally { await p.close(); }
      }
      return fails;
    },
  },
  {
    name: 'spaces-switch',
    desc: '工作空间（HB-025）：新建、改名、切换（来回换内容不变、撤销记录清空）、刷新后还在同一个空间、复制当前空间、归档和恢复、删除要点两次且能撤销、当前空间不能归档；主页左下角的切换按钮和菜单；只有默认空间跟随同步；以前的版本只列当前空间的；另一个标签页跟着换，那边没保存的改动存回原来的空间；另一个空间的界面语言不一样时重新载入；无障碍',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const L = async () => (await storage(a)).local;
      const click = (sel, text) => a.eval(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find(x => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);
      try {
        await sleep(300);
        const orig = await inPage(a, `return H.note().text`);
        // 新建
        await inPage(a, `setEditing(true); tab = 'more'; renderSide();`);
        want(await a.eval(`!!document.querySelector('#spaceBox .sp-row.cur')`), '「更多」里没有工作空间列表');
        want(await a.eval(`document.querySelector('#spaceBtn')?.textContent.trim() === '默认空间'`), '编辑面板顶上应该显示「默认空间」');
        want(!(await a.eval(`!!document.querySelector('#spaceChip')`)), '只有一个空间时主页上不该有切换按钮');
        want(await click('#spaceBox .btns button', '新建空间'), '找不到「新建空间」按钮');
        await sleep(400);
        let st = await L();
        const W = st.spaces.active;
        want(W !== 'default' && st.spaces.list.length === 2 && st.layout.space === W, '新建后应该换到新空间：' + JSON.stringify({ a: W, n: st.spaces.list.length, s: st.layout.space }));
        want(has(st.spaces.data.default, orig) && !has(st.layout, orig), '原来的主页应该存进索引，新空间是空白主页');
        want(await a.eval(`document.activeElement?.dataset.fk === 'spaceName'`), '新建后名字输入框应该有焦点');
        await a.eval(`(() => { const i = document.activeElement; i.value = '工作'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); })()`);
        await sleep(200);
        st = await L();
        want(st.spaces.list.find(x => x.id === W)?.name === '工作', '改名没有保存');
        want(await a.eval(`document.querySelector('#spaceBtn').textContent.trim() === '工作'`), '编辑面板顶上的名字没有更新');
        // 在新空间里改一下，再换回去
        await inPage(a, `page.title = '工作标题'; save(); flushSave();`); await sleep(100);
        const syncBefore = JSON.stringify((await storage(a)).sync || {});
        await sleep(4500); // 同步要 4 秒后才推送
        want(JSON.stringify((await storage(a)).sync || {}) === syncBefore, '不是默认空间时不该推送到同步');
        want(await a.eval(`!document.querySelector('#syncBox')`) && /每个空间单独选择要不要同步/.test(await a.eval(`document.querySelector('#sideBody').textContent`)), '新空间默认不同步，「同步」里应该说明每个空间单独选择');
        await inPage(a, `takeSnapshot('preset')`); await sleep(200);
        await inPage(a, `page.title = '工作标题2'; save();`); // 还没保存（250 ms 后才存）就换空间
        want(await click('#spaceBox .sp-n', '默认空间'), '列表里找不到默认空间'); await sleep(400);
        st = await L();
        want(st.spaces.active === 'default' && st.layout.space === 'default' && await inPage(a, `return H.note().text`) === orig, '换回默认空间后内容不对');
        want(st.spaces.data[W]?.page?.title === '工作标题2', '换走以后新空间的改动（包括还没来得及保存的）应该存在索引里：' + st.spaces.data[W]?.page?.title);
        want(await a.eval(`document.querySelector('#undoBtn').disabled`), '换空间后撤销记录应该清空（不然会把别的空间的内容撤销进来）');
        want(/已换到「默认空间」/.test(await inPage(a, `return H.toast()`)), '换空间后应该有提示');
        await sleep(300);
        want(!(await a.eval(`[...document.querySelectorAll('#snapList li')].some(li => /套用模板之前/.test(li.textContent))`)), '以前的版本里不该有别的空间的快照');
        // 刷新：还在同一个空间；换到工作再刷新
        await inPage(a, `goSpace(${JSON.stringify(W)})`); await sleep(300);
        await openHomebase(b, origin, { page: a }); await sleep(400);
        want(await a.eval(`page.title`) === '工作标题2' && await a.eval(`shown`) === W, '刷新后应该还在「工作」空间');
        want(await a.eval(`document.querySelector('#spaceChip')?.textContent.trim() === '工作'`), '有两个空间时主页左下角应该有切换按钮，显示当前空间');
        // 切换按钮的菜单
        await a.eval(`document.querySelector('#spaceChip').click()`); await sleep(150);
        const items = await a.eval(`[...document.querySelectorAll('.ctx .ctx-i .t')].map(x => x.textContent)`);
        want(JSON.stringify(items.slice(0, 2)) === '["默认空间","工作"]' && items.includes('新建空间') && items.includes('管理空间…'), '切换菜单：' + JSON.stringify(items));
        await click('.ctx .ctx-i', '默认空间'); await sleep(400);
        want(await a.eval(`shown`) === 'default', '在切换菜单里点「默认空间」没换过去');
        // 复制当前空间
        await inPage(a, `setEditing(true); tab = 'more'; renderSide();`);
        await click('#spaceBox .btns button', '复制当前空间'); await sleep(400);
        st = await L();
        const C = st.spaces.active;
        want(C !== 'default' && C !== W && st.spaces.list.find(x => x.id === C)?.name === '默认空间 的副本' && JSON.stringify(st.layout.root) === JSON.stringify(st.spaces.data.default.root), '复制当前空间：' + JSON.stringify({ C, names: st.spaces.list.map(x => x.name) }));
        await a.eval(`document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await sleep(100);
        want(await inPage(a, `return editing`), '在名字输入框里按 Esc 不该退出编辑');
        want(!(await a.eval(`!!document.querySelector('#spaceBox .sp-row.cur button[title="归档"]')`)), '当前空间不该有归档按钮');
        // 归档、恢复、删除
        await inPage(a, `goSpace('default')`); await sleep(300);
        await inPage(a, `tab = 'more'; renderSide();`);
        await a.eval(`[...document.querySelectorAll('#spaceBox .sp-row')].find(r => /的副本/.test(r.textContent)).querySelector('button[title="归档"]').click()`); await sleep(300);
        st = await L();
        want(st.spaces.list.find(x => x.id === C)?.archived === true && !!st.spaces.data[C], '归档后应该还留着数据');
        want(!(await a.eval(`[...document.querySelectorAll('#spaceBox .sp-list:not(.arch) .sp-row')].some(r => /的副本/.test(r.textContent))`)), '归档的空间不该出现在列表里');
        await a.eval(`document.querySelector('#spaceBtn').click()`); await sleep(150);
        want(!(await a.eval(`[...document.querySelectorAll('.ctx .ctx-i .t')].some(x => /的副本/.test(x.textContent))`)), '归档的空间不该出现在切换菜单里');
        await a.eval(`closeMenus(0)`);
        await click('#spaceBox .arch button', '恢复'); await sleep(300);
        want((await L()).spaces.list.find(x => x.id === C)?.archived === false, '恢复后应该回到列表');
        await inPage(a, `archiveSpace(${JSON.stringify(C)})`); await sleep(300);
        await click('#spaceBox .arch button', '删除'); await sleep(200);
        want(!!(await L()).spaces.data[C], '删除只点一次不该删');
        await click('#spaceBox .arch button', '再点一次确认'); await sleep(300);
        st = await L();
        want(!st.spaces.list.some(x => x.id === C) && !st.spaces.data[C], '点两次后应该删除');
        await a.eval(`document.querySelector('.toast button').click()`); await sleep(300);
        st = await L();
        want(st.spaces.list.some(x => x.id === C && x.archived) && !!st.spaces.data[C], '删除后点「撤销」应该回来');
        // 无障碍
        const ally = await a.eval(`JSON.stringify({ u: __hbA11y.unnamed(), c: __hbA11y.lowContrast() })`);
        const A11 = JSON.parse(ally);
        want(!A11.u.length && !A11.c.length, '无障碍：' + ally.slice(0, 300));
        await inPage(a, `setEditing(false)`); await sleep(300);
        const A12 = JSON.parse(await a.eval(`JSON.stringify({ u: __hbA11y.unnamed(), c: __hbA11y.lowContrast() })`));
        want(!A12.u.length && !A12.c.length, '无障碍（主页）：' + JSON.stringify(A12).slice(0, 300));
        // 两个标签页：B 有没保存的改动时 A 换了空间
        const { page: bb } = await openHomebase(b, origin, { context: a.ctx });
        try {
          await sleep(300);
          want(await bb.eval(`shown`) === 'default', 'B 打开时应该是默认空间');
          await bb.eval(`page.title = 'B 没保存的'; save();`);
          await inPage(a, `goSpace(${JSON.stringify(W)})`);
          for (let t = 0; t < 30 && (await bb.eval(`shown`)) !== W; t++) await sleep(100);
          await sleep(300);
          st = await L();
          want(await bb.eval(`shown`) === W && await bb.eval(`page.title`) === '工作标题2', 'B 应该跟着换到「工作」');
          want(st.spaces.data.default?.page?.title === 'B 没保存的', 'B 没保存的改动应该存回默认空间：' + st.spaces.data.default?.page?.title);
          want(st.layout.space === W && st.layout.page.title === '工作标题2', 'B 的改动不该覆盖现在的布局');
          want(/另一个标签页换到了空间「工作」/.test(await inPage(bb, `return H.toast()`)), 'B 应该有提示');
          // B 改名，A 跟着更新
          await inPage(bb, `putSpaces(HBSpaces.rename(spaces, ${JSON.stringify(W)}, '工作二'))`);
          for (let t = 0; t < 20 && !(await a.eval(`document.querySelector('#spaceChip')?.textContent.trim() === '工作二'`)); t++) await sleep(100);
          want(await a.eval(`document.querySelector('#spaceChip')?.textContent.trim() === '工作二'`), '别的标签页改名后这里的切换按钮没更新');
        } finally { await bb.close(); }
        // 另一个空间的界面语言不一样：换过去时重新载入
        await inPage(a, `page.lang = 'en'; save(); flushSave();`); await sleep(200);
        await a.eval(`localStorage.setItem('hbLang', 'en')`);
        await a.eval(`window.__beforeSwitch = 1`);
        await inPage(a, `goSpace('default')`).catch(() => {});
        for (let t = 0; t < 30 && (await a.eval(`window.__beforeSwitch === 1`).catch(() => true)); t++) await sleep(100);
        await sleep(800);
        want(!(await a.eval(`window.__beforeSwitch === 1`).catch(() => true)), '换到界面语言不同的空间后应该马上重新载入（不是等下次打开）');
        want(await a.eval(`shown`).catch(() => '') === 'default' && (await a.eval(`localStorage.getItem('hbLang')`).catch(() => '')) === 'auto', '重新载入后应该是默认空间、界面语言跟着换');
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'spaces-sync',
    desc: '工作空间的同步（HB-026）：新空间默认不同步，打开后推送到单独的键（默认空间的键不变，旧版本照样能读）；另一台电脑改了不在显示的空间、改了正在显示的空间（两边都改了时留副本、能换回来）、新建了空间、停止同步了空间；关掉时同步里的那份删掉；打开时拉取关着时的更新；容量不够时说明是哪个空间，关掉别的空间的同步后自动再试；同一台电脑另一个标签页不产生冲突副本',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const st = async () => storage(a);
      // 另一台电脑推送了这个空间：以这里的布局为底，改标题
      const remote = (id, title, rev, ahead = 2000, name) => inPage(a, `
        const base = JSON.parse(JSON.stringify(layoutOfSpace(${JSON.stringify(id)}) || { v: 4, page: clone(DEFAULT_PAGE), root: defaultTree() }));
        base.page.title = ${JSON.stringify(title)};
        const enc = HBSync.encodeSpace(${JSON.stringify(id)}, { v: 4, page: base.page, root: base.root }, { savedAt: Date.now() + ${ahead}, rev: ${rev}, name: ${JSON.stringify(name ?? '工作')} });
        await chrome.storage.sync.set(enc.items);`);
      const entryOf = (id) => a.eval(`JSON.stringify(spaces.list.find(x => x.id === ${JSON.stringify(id)}) || null)`).then(JSON.parse);
      try {
        await sleep(3600); // 默认空间打开 3 秒后第一次推送
        await inPage(a, `await createSpace(false)`); await sleep(300);
        const W = await a.eval(`shown`);
        await inPage(a, `spaceNaming = null; await putSpaces(HBSpaces.rename(spaces, shown, '工作'));`);
        await sleep(4600);
        want(!Object.keys((await st()).sync).some(k => k.startsWith('spm_')), '新空间默认不该同步');
        // 打开同步（点「更多 › 同步」里的开关）
        await inPage(a, `setEditing(true); tab = 'more'; renderSide();`);
        await a.eval(`document.querySelector('#sideBody [data-fk="sync"]')?.click() ?? [...document.querySelectorAll('#sideBody .tg, #sideBody label')].find(x => /跟随账号同步/.test(x.textContent))?.querySelector('input,button')?.click()`);
        await sleep(600);
        let S = await st(), dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want((await entryOf(W))?.sync === true, '点开关后应该打开同步');
        want(dec && dec.rev === 1 && dec.name === '工作' && JSON.stringify(dec.layout.root) === JSON.stringify(await a.eval(`JSON.stringify(root)`).then(JSON.parse)), '打开后应该推送到 spm_ / spc_ 键：' + JSON.stringify(dec && { rev: dec.rev, name: dec.name }));
        want(!!S.sync.syncMeta && (() => { try { return !!JSON.parse(Array.from({ length: S.sync.syncMeta.n }, (_, i) => S.sync['sync_' + i]).join('')).root; } catch (_) { return false; } })(), '默认空间的同步键（旧版本读的）应该还在、能读');
        want(/已同步，修订 1/.test(await a.eval(`document.querySelector('#syncBox')?.textContent || ''`)), '同步状态里应该显示修订号');
        want(await a.eval(`[...document.querySelectorAll('#spaceBox .sp-row')].find(r => /工作/.test(r.textContent))?.textContent.includes('同步')`), '空间列表里应该标出「同步」');
        // 改一下：4 秒后推送
        await inPage(a, `page.title = 'W1'; save(); flushSave();`); await sleep(4600);
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.rev === 2 && dec.layout.page.title === 'W1', '改动后应该推送（修订 2）：' + JSON.stringify(dec && [dec.rev, dec.layout.page.title]));
        want((await st()).local.spaces.list.find(x => x.id === W)?.rev === 2, '推送后本地存的修订号也要更新（不然下次打开会再推一遍）');
        // 离开时还没推送，另一台电脑推送了一个更旧的改动：不在显示的空间里两边都改了，留这里的、那份存成这个空间的副本
        await inPage(a, `page.title = 'W-离开前'; save(); flushSave(); clearTimeout(spT); spT = null; await goSpace('default'); clearTimeout(spT); spT = null;`);
        await remote(W, 'W-更旧的', 3, -600000); await sleep(600);
        S = await st();
        want(await a.eval(`spaces.data[${JSON.stringify(W)}]?.page.title`) === 'W-离开前' && (S.local.layoutConflicts || []).some(c => c.space === W && c.layout.page.title === 'W-更旧的'), '不在显示的空间两边都改了：应该留这里更新的、那份存成这个空间的副本');
        await inPage(a, `await pushSpaces()`); await sleep(200);
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.rev === 4 && dec.layout.page.title === 'W-离开前', '留下的这份应该推送出去（修订 4）：' + JSON.stringify(dec && [dec.rev, dec.layout.page.title]));
        // 另一台电脑改了不在显示的空间
        await inPage(a, `await goSpace('default')`); await sleep(300);
        await remote(W, 'W-远程', 5); await sleep(600);
        want(await a.eval(`spaces.data[${JSON.stringify(W)}]?.page.title`) === 'W-远程' && (await entryOf(W)).rev === 5, '另一台电脑的改动应该进到不在显示的空间里');
        want(await a.eval(`shown`) === 'default' && await inPage(a, `return H.note().text`) !== null, '不该换掉正在显示的默认空间');
        // 正在显示的空间：两边都改了
        await inPage(a, `await goSpace(${JSON.stringify(W)})`); await sleep(300);
        await inPage(a, `page.title = 'W-本地'; save(); flushSave(); clearTimeout(spT); spT = null; setEditing(false);`); await sleep(100);
        await remote(W, 'W-远程2', 6, 5000); await sleep(700);
        S = await st();
        want(await a.eval(`page.title`) === 'W-远程2', '另一台电脑的更新（更新）应该用上：' + await a.eval(`page.title`));
        want((S.local.layoutConflicts || []).some(c => c.space === W && c.layout.page.title === 'W-本地'), '这里没推送的改动应该存成这个空间的冲突副本');
        want(/在另一台电脑上也改了/.test(await inPage(a, `return H.toast()`)), '两边都改了应该提示');
        await a.eval(`document.querySelector('.toast button')?.click()`); await sleep(500);
        want(await a.eval(`page.title`) === 'W-本地', '点「换回我的」应该换回来');
        await sleep(4600);
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.rev === 7 && dec.layout.page.title === 'W-本地', '换回来以后应该推送（修订 7）：' + JSON.stringify(dec && [dec.rev, dec.layout.page.title]));
        // 另一台电脑新建了空间、又停止同步
        await inPage(a, `const enc = HBSync.encodeSpace('far-1', { v: 4, page: clone(DEFAULT_PAGE), root: defaultTree() }, { savedAt: Date.now(), rev: 1, name: '远程空间' }); await chrome.storage.sync.set(enc.items);`);
        await sleep(600);
        let far = await entryOf('far-1');
        want(far?.sync === true && far.name === '远程空间' && await a.eval(`!!spaces.data['far-1']?.root`), '另一台电脑新建的空间应该出现：' + JSON.stringify(far));
        want(/从另一台电脑同步来了空间「远程空间」/.test(await inPage(a, `return H.toast()`)), '新空间同步来时应该提示');
        await inPage(a, `await chrome.storage.sync.remove(HBSync.spaceKeys(__hbMock.sync, 'far-1'))`); await sleep(500);
        far = await entryOf('far-1');
        want(far && !far.sync && await a.eval(`!!spaces.data['far-1']?.root`), '另一台电脑停止同步后，这里的内容应该留着、不再同步：' + JSON.stringify(far));
        want(/停止同步或删除了/.test(await inPage(a, `return H.toast()`)), '停止同步时应该提示');
        // 关着的时候另一台电脑改了：打开时拉取
        await a.eval(`(() => { const m = JSON.parse(localStorage.getItem('__hbMock')); const base = { v: 4, page: { ...m.local.layout.page, title: 'W-关着时' }, root: m.local.layout.root };
          const enc = HBSync.encodeSpace(${JSON.stringify(W)}, base, { savedAt: Date.now() + 9000, rev: 8, name: '工作' });
          Object.keys(m.sync).filter(k => k.startsWith('spc_${W}_')).forEach(k => delete m.sync[k]); Object.assign(m.sync, enc.items); localStorage.setItem('__hbMock', JSON.stringify(m)); })()`);
        await openHomebase(b, origin, { page: a }); await sleep(2200);
        want(await a.eval(`shown`) === W && await a.eval(`page.title`) === 'W-关着时' && (await entryOf(W)).rev === 8, '打开时应该拉取关着时的更新：' + await a.eval(`page.title`));
        // 容量不够：另一个空间占了大部分
        await inPage(a, `await createSpace(false); spaceNaming = null; await putSpaces(HBSpaces.rename(spaces, shown, '大的'));
          findRole('main').kids.push(mk('note', { text: 'x'.repeat(55000) })); save(); flushSave(); await setSpaceSync(shown, true);`);
        await sleep(800);
        const X = await a.eval(`shown`);
        want(!!(await st()).sync['spm_' + X], '大的空间（55 KB）自己放得下，应该推送了：' + await a.eval(`JSON.stringify({ spSync, others: syncState.others, def: syncState.bytes, keys: Object.keys(__hbMock.sync).filter(k => !/_\\d+$/.test(k)) })`));
        await inPage(a, `await goSpace(${JSON.stringify(W)}); findRole('main').kids.push(mk('note', { text: 'w'.repeat(40000) })); save(); flushSave(); await pushSpaces();`);
        await sleep(400);
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.rev === 8 && !JSON.stringify(dec.layout).includes('wwwwwwww'), '放不下时同步里原来的那份不该被改动');
        want(/「工作」没有同步/.test(await inPage(a, `return H.toast()`)), '放不下时应该提示是哪个空间：' + await inPage(a, `return H.toast()`));
        await inPage(a, `setEditing(true); tab = 'more'; renderSide();`); await sleep(100);
        want(/超过了 Chrome 同步的容量/.test(await a.eval(`document.querySelector('#syncBox')?.textContent || ''`)) && /其他空间|KB/.test(await a.eval(`document.querySelector('#syncBox')?.textContent || ''`)), '「同步」里应该说明容量不够');
        want(/容量不够，没同步/.test(await a.eval(`document.querySelector('#spaceBox')?.textContent || ''`)), '空间列表里应该标出没同步');
        // 默认空间推送时也要把其他空间占的算上：放不下时不写、提示里说到别的空间
        await inPage(a, `setEditing(false); await goSpace('default'); document.querySelectorAll('.toast').forEach(t => t.remove());
          findRole('main').kids.push(mk('note', { text: 'd'.repeat(45000) })); save(); flushSave(); await pushSync();`); await sleep(300);
        want(!(await a.eval(`(H => H.syncText())({ syncText: () => { const s = __hbMock.sync; let t = ''; for (let i = 0; i < s.syncMeta.n; i++) t += s['sync_' + i] || ''; return t; } })`)).includes('ddddd'), '默认空间加上其他空间放不下时不该写');
        want(/同步的空间加起来超过了/.test(await inPage(a, `return H.toast()`)), '默认空间放不下时应该说明是同步的空间加起来超了：' + await inPage(a, `return H.toast()`));
        await inPage(a, `const m = findRole('main'); m.kids = m.kids.filter(k => !JSON.stringify(k).includes('ddddd')); save(); flushSave(); await pushSync();`); await sleep(300);
        await sleep(1500); // 换空间后 1 秒的那次推送先过去（那时还放不下），下面只看关掉同步后的自动再试
        want(!JSON.stringify(await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`)).includes('wwwwwwww'), '大空间还在同步时工作空间应该还是放不下');
        // 关掉大空间的同步：同步里那份删掉，工作空间自动再试
        await inPage(a, `await setSpaceSync(${JSON.stringify(X)}, false);`); await sleep(1000);
        S = await st();
        want(!S.sync['spm_' + X] && !Object.keys(S.sync).some(k => k.startsWith('spc_' + X + '_')), '关掉同步后同步里的那份应该删掉');
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.rev === 9 && JSON.stringify(dec.layout).includes('wwwwwwww'), '空出容量后应该自动再推送工作空间：' + JSON.stringify(dec && dec.rev));
        want(/「工作」已恢复同步/.test(await inPage(a, `return H.toast()`)), '恢复同步时应该提示');
        // 变小以后多出来的分块要删掉
        await inPage(a, `await goSpace(${JSON.stringify(W)}); const m = findRole('main'); m.kids = m.kids.filter(k => !JSON.stringify(k).includes('wwwww')); save(); flushSave(); await pushSpaces();`); await sleep(300);
        S = await st();
        want(Object.keys(S.sync).filter(k => k.startsWith('spc_' + W + '_')).length === S.sync['spm_' + W]?.n, '空间变小后多出来的分块应该删掉：' + Object.keys(S.sync).filter(k => k.startsWith('spc_' + W + '_')).length + ' / ' + S.sync['spm_' + W]?.n);
        // 正在编辑时另一台电脑推送了：拉取推迟，这时也不能推送盖掉那份；退出编辑后按冲突处理，两份都留
        const r0 = (await st()).sync['spm_' + W].rev;
        await inPage(a, `setEditing(true); page.title = 'W-编辑中'; save(); flushSave();`);
        await remote(W, 'W-编辑时远程', r0 + 1, 3000); await sleep(500);
        await inPage(a, `await pushSpaces()`); await sleep(400);
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(dec?.layout.page.title === 'W-编辑时远程', '编辑时不该推送盖掉另一台电脑的新版本：' + dec?.layout.page.title);
        await inPage(a, `setEditing(false)`); await sleep(2500);
        S = await st();
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, ${JSON.stringify(W)}))`).then(JSON.parse);
        want(await a.eval(`page.title`) === 'W-编辑时远程' && (S.local.layoutConflicts || []).some(c => c.space === W && c.layout.page.title === 'W-编辑中') && dec?.layout.page.title === 'W-编辑时远程',
          '退出编辑后：用另一台电脑更新的那份，编辑的存成副本：' + JSON.stringify([await a.eval(`page.title`), dec?.layout.page.title]));
        // 不在编辑、刚改了还没保存（250 毫秒内）时另一台电脑推送了：保存完再拉取，不用等下一次退出编辑
        const r1 = (await st()).sync['spm_' + W].rev;
        await inPage(a, `page.title = 'W-待保存'; save();
          const enc = HBSync.encodeSpace(${JSON.stringify(W)}, { v: 4, page: { ...clone(page), title: 'W-保存时远程' }, root: clone(root) }, { savedAt: Date.now() + 3000, rev: ${r1 + 1}, name: '工作' });
          await chrome.storage.sync.set(enc.items);`); await sleep(1800);
        want(await a.eval(`page.title`) === 'W-保存时远程', '还没保存完时同步来的更新应该在保存后拉取：' + await a.eval(`page.title`));
        // 这里关着同步、同步里却有这个空间（另一台电脑后来又推送了，修订 9）：重新打开同步时不能直接盖掉那份
        await inPage(a, `const enc = HBSync.encodeSpace('far-1', { v: 4, page: { ...clone(DEFAULT_PAGE), title: '远程第二版' }, root: defaultTree() }, { savedAt: Date.now() + 1000, rev: 9, name: '远程空间' }); await chrome.storage.sync.set(enc.items);`); await sleep(400);
        want(await a.eval(`spaces.data['far-1']?.page.title`) !== '远程第二版', '关着同步时不该收另一台电脑的版本');
        await inPage(a, `await setSpaceSync('far-1', true)`); await sleep(600);
        S = await st();
        dec = await a.eval(`JSON.stringify(HBSync.decodeSpace(__hbMock.sync, 'far-1'))`).then(JSON.parse);
        want(dec?.rev === 9 && dec.layout.page.title === '远程第二版', '重新打开同步时不该直接盖掉同步里另一台电脑的那份：' + JSON.stringify(dec && [dec.rev, dec.layout.page.title]));
        want(await a.eval(`spaces.data['far-1']?.page.title`) === '远程第二版' && (S.local.layoutConflicts || []).some(c => c.space === 'far-1'), '重新打开同步时：用同步里更新的那份，这里原来的存成副本');
        // 同一台电脑的另一个标签页：自己推送引起的事件不算冲突
        const conflicts0 = ((await st()).local.layoutConflicts || []).length;
        const { page: bb } = await openHomebase(b, origin, { context: a.ctx });
        try {
          await sleep(1800);
          await inPage(a, `setEditing(false); page.title = 'A 改的'; save(); flushSave(); await pushSpaces();`); await sleep(1200);
          want(await bb.eval(`page.title`) === 'A 改的', '另一个标签页应该跟着更新');
          want(((await st()).local.layoutConflicts || []).length === conflicts0, '同一台电脑的两个标签页不该产生冲突副本');
          want(!/另一台电脑/.test(await inPage(bb, `return H.toast()`)), '另一个标签页不该提示「另一台电脑」');
        } finally { await bb.close(); }
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'palette',
    desc: '命令面板（HB-027）：⌘K / Ctrl+K 在搜索框里也能打开（对话框、焦点在输入框）；没输入时列出主页上的链接；输入后搜索书签（去掉主页上已有的）、给出「用 Google 搜索」；上下键移动（aria-activedescendant、aria-selected）、Enter 打开（按页面的打开方式）、⌘Enter 在新标签页打开；输入网址时第一项是打开网址；搜空间名、Enter 换过去；编辑时 Esc 只关面板不退出编辑；再按 ⌘K 关闭；点背景关闭；关闭后焦点回到原来的地方；背景右击菜单里有「命令面板」；不读浏览记录；没有无名控件',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const CMD = 4; // 测试页面的平台固定是 Mac（cdp.mjs 里的 MacIntel），不管跑测试的是什么系统；Windows 另外开一个页面测
      const key = async (k, code, vk, mods = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); await sleep2(120); };
      const cmdK = () => key('k', 'KeyK', 75, CMD);
      const down = () => key('ArrowDown', 'ArrowDown', 40), up = () => key('ArrowUp', 'ArrowUp', 38);
      const enter = (mods = 0) => key('Enter', 'Enter', 13, mods), esc = () => key('Escape', 'Escape', 27);
      const typeText = async (t) => { await a.send('Input.insertText', { text: t }); await sleep2(500); };
      const S = () => a.eval(`JSON.stringify((() => { const p = document.querySelector('.pal'), inp = p?.querySelector('.pal-in'); const ad = inp?.getAttribute('aria-activedescendant');
        return { open: !!p, focus: document.activeElement === inp, role: p?.getAttribute('role'), modal: p?.getAttribute('aria-modal'),
          heads: [...document.querySelectorAll('.pal .sg-head')].map(h => h.textContent),
          rows: [...document.querySelectorAll('.pal .sg')].map(r => r.querySelector('.sg-main').textContent + ' | ' + (r.querySelector('.sg-sub')?.textContent || '')),
          on: ad ? document.getElementById(ad)?.querySelector('.sg-main').textContent + ' | ' + (document.getElementById(ad)?.querySelector('.sg-sub')?.textContent || '') : null,
          onIdx: ad ? [...document.querySelectorAll('.pal .sg')].indexOf(document.getElementById(ad)) : -1, sel: [...document.querySelectorAll('.pal .sg[aria-selected=true]')].length,
          active: document.activeElement?.className || document.activeElement?.tagName };
      })())`).then(JSON.parse);
      try {
        await a.eval(`window.__opened = []; window.openUrl = (u, w) => __opened.push([u, w]); window.__hist = 0; chrome.history = { search: async () => { if (/\bpal[A-Z]|openPalette/.test(new Error().stack)) __hist++; return []; } }; 1`);
        await sleep2(400);
        await a.eval(`page.linkTarget = 'same'; document.querySelector('.search input').focus(); 1`); // 先确定焦点在搜索框、链接在当前标签页打开
        const focus0 = await a.eval(`document.activeElement?.closest?.('.search') ? 'search' : document.activeElement?.tagName`);
        want(focus0 === 'search', '准备：焦点应该在搜索框');
        await a.eval(`window.__kd = []; addEventListener('keydown', e => __kd.push([e.key, e.code, e.ctrlKey, e.metaKey, e.keyCode, e.defaultPrevented, e.target.tagName]), true); addEventListener('error', e => __kd.push(['error', String(e.message)])); 1`);
        await cmdK();
        let s = await S();
        // 诊断（HB-028）：Linux 上的 CI 里 Ctrl+K 没打开过面板，把页面收到的按键和报错带上
        want(s.open && s.focus && s.role === 'dialog' && s.modal === 'true', '⌘K 应该打开命令面板，焦点在输入框：' + JSON.stringify(s) + ' 收到的按键：' + await a.eval(`JSON.stringify({ kd: __kd, mac: typeof IS_MAC === 'undefined' ? 'undef' : IS_MAC, p: navigator.userAgentData?.platform || navigator.platform })`) + ' 页面报错：' + JSON.stringify(a.errors.slice(0, 3)));
        if (!s.open) { fails.push('Ctrl+K 没打开面板，后面的步骤不用看'); return fails; }
        want(s.heads.includes('主页上的链接') && s.rows.some(r => r.startsWith('Gmail')), '没输入时应该列出主页上的链接：' + JSON.stringify(s.rows));
        await esc();
        // 网站图标模块的来源是「快捷方式」（自己的列表）时，里面的网站也算主页上的链接
        await a.eval(`(() => { let f; (function w(n) { if (n.type === 'shortcuts') f = f || n; (n.kids || []).forEach(w); })(root); f.source = 'list'; f.links = [{ title: '我的列表里的站', url: 'https://mine.example.net/' }]; })()`);
        await cmdK(); s = await S();
        want(s.rows.some(r => r.startsWith('我的列表里的站')), '来源是「快捷方式」的网站图标应该列在主页上的链接里：' + JSON.stringify(s.rows));
        want(await a.eval(`__hbA11y.unnamed().length`) === 0, '命令面板里有无名控件：' + await a.eval(`JSON.stringify(__hbA11y.unnamed())`));
        await typeText('wikipedia');
        s = await S();
        want(s.rows[0] === 'wikipedia | 用 Google 搜索', '第一项应该是「用 Google 搜索」：' + JSON.stringify(s.rows));
        want(s.heads.includes('书签') && s.rows[1] === 'Wikipedia | wikipedia.org', '应该搜到书签 Wikipedia：' + JSON.stringify(s));
        want(s.onIdx === 0 && s.sel === 1, '默认选中第一项：' + JSON.stringify(s));
        await down(); s = await S();
        want(s.on === 'Wikipedia | wikipedia.org' && s.sel === 1, '↓ 应该选到 Wikipedia：' + s.on);
        await up(); await up(); s = await S();
        want(s.onIdx === s.rows.length - 1, '↑ 到头后应该绕到最后一项：' + s.onIdx + ' / ' + s.rows.length);
        await down(); await down();
        await enter();
        s = await S();
        let op = await a.eval(`JSON.stringify(__opened)`).then(JSON.parse);
        want(!s.open && op.length === 1 && op[0][0] === 'https://www.wikipedia.org/' && op[0][1] === 'same', 'Enter 应该按页面的打开方式（当前标签页）打开 Wikipedia 并关闭面板：' + JSON.stringify(op));
        want((await a.eval(`document.activeElement?.closest?.('.search') ? 'search' : document.activeElement?.tagName`)) === focus0, '关闭后焦点应该回到原来的地方：' + s.active);
        // 网址
        await cmdK(); await typeText('example.com/abc');
        s = await S();
        want(s.rows[0] === 'example.com/abc | 打开网址', '输入网址时第一项是打开网址：' + JSON.stringify(s.rows));
        await enter(CMD);
        op = await a.eval(`JSON.stringify(__opened)`).then(JSON.parse);
        want(JSON.stringify(op[1]) === JSON.stringify(['https://example.com/abc', 'new']), '⌘Enter 应该在新标签页打开：' + JSON.stringify(op[1]));
        // Tab 不把焦点带出面板；搜索引擎跟页面上的搜索框
        await a.eval(`(() => { let f; (function w(n) { if (n.type === 'search') f = n; (n.kids || []).forEach(w); })(root); f.engine = 'bing'; })()`);
        await cmdK(); await typeText('天气');
        await key('Tab', 'Tab', 9); s = await S();
        want(s.open && s.focus, 'Tab 不该把焦点带出面板：' + s.active);
        want(s.rows[0] === '天气 | 用 Bing 搜索', '搜索那一项应该用页面上搜索框的引擎：' + s.rows[0]);
        await esc();
        await a.eval(`(() => { let f; (function w(n) { if (n.type === 'search') f = n; (n.kids || []).forEach(w); })(root); f.engine = 'google'; })()`);
        // 搜索
        await cmdK(); await typeText('天气 预报');
        await enter();
        op = await a.eval(`JSON.stringify(__opened)`).then(JSON.parse);
        want(op[2]?.[0] === 'https://www.google.com/search?q=' + encodeURIComponent('天气 预报'), 'Enter 应该用 Google 搜索：' + JSON.stringify(op[2]));
        // 工作空间
        await a.eval(`(async () => { await createSpace(false); spaceNaming = null; await putSpaces(HBSpaces.rename(spaces, shown, '研究')); setEditing(false); await goSpace('default'); })()`);
        await sleep2(600);
        const R = await a.eval(`spaces.list.find(x => x.name === '研究').id`);
        await cmdK(); s = await S();
        want(s.heads.includes('工作空间') && s.rows.some(r => r === '默认空间 | 当前空间'), '有两个空间时没输入也列出空间：' + JSON.stringify(s.rows));
        await typeText('研究');
        for (let i = 0; i < 12 && (await S()).on !== '研究 | 换到这个空间'; i++) await down();
        await enter(); await sleep2(800);
        want(await a.eval(`shown`) === R && !(await S()).open, '选空间后 Enter 应该换过去：' + await a.eval(`shown`));
        // 编辑时：Esc 只关面板
        await a.eval(`setEditing(true)`); await sleep2(300);
        await cmdK(); await esc(); s = await S();
        want(!s.open && await a.eval(`editing`), '编辑时 Esc 应该只关面板、不退出编辑');
        await cmdK(); await cmdK();
        want(!(await S()).open, '再按 ⌘K 应该关闭');
        await cmdK();
        await a.eval(`document.querySelector('.pal-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); 1`); await sleep2(100);
        want(!(await S()).open, '点背景应该关闭');
        await a.eval(`setEditing(false)`); await sleep2(300);
        // 背景右击菜单
        await a.eval(`page.bgMenu = 'page'; document.body.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 30, clientY: 300 })); 1`); await sleep2(200);
        const item = await a.eval(`[...document.querySelectorAll('.ctx .ctx-i')].find(b => /命令面板/.test(b.textContent))?.textContent || ''`);
        want(/命令面板（(⌘K|Ctrl\+K)）/.test(item), '背景右击菜单里应该有「命令面板」：' + item);
        await a.eval(`[...document.querySelectorAll('.ctx .ctx-i')].find(b => /命令面板/.test(b.textContent))?.click(); 1`); await sleep2(200);
        want((await S()).open, '点菜单里的「命令面板」应该打开');
        await esc();
        want(await a.eval(`__hist`) === 0, '命令面板不该读浏览记录');
        // Mac：文字框里的 Ctrl+K（删到行尾）留给系统，文字框外面的 Ctrl+K 能打开
        await a.eval(`document.querySelector('.search input').focus(); 1`);
        await key('k', 'KeyK', 75, 2);
        want(!(await S()).open, 'Mac 上文字框里的 Ctrl+K 应该留给系统');
        await a.eval(`document.activeElement.blur(); 1`);
        await key('k', 'KeyK', 75, 2);
        want((await S()).open, 'Mac 上文字框外面的 Ctrl+K 也应该能打开');
        await esc();
        // 深色主题：选中行、分组标题、提示文字的对比度
        await a.eval(`page.mode = 'dark'; applyPage(); 1`); await sleep2(300);
        await cmdK(); await typeText('example');
        const low = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('.pal')))`).then(JSON.parse);
        want(!low.length, '深色主题下命令面板里有对比度不够的文字：' + JSON.stringify(low));
        await esc();
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
      } finally { await a.close(); }
      // Windows / Linux：Ctrl+K，在搜索框里也能打开；菜单里写 Ctrl+K
      const { page: w } = await openHomebase(b, origin, { seed: { ...typical(), platform: 'Win32' } });
      try {
        await sleep2(400);
        await w.eval(`document.querySelector('.search input').focus(); 1`);
        for (const type of ['rawKeyDown', 'keyUp']) await w.send('Input.dispatchKeyEvent', { type, key: 'k', code: 'KeyK', windowsVirtualKeyCode: 75, modifiers: 2 });
        await sleep2(200);
        want(await w.eval(`!!document.querySelector('.pal') && document.activeElement?.className === 'pal-in'`), 'Windows 上在搜索框里按 Ctrl+K 应该打开命令面板');
        want(/Ctrl\+Enter/.test(await w.eval(`document.querySelector('.pal-foot')?.textContent || ''`)), 'Windows 上提示应该写 Ctrl+Enter');
      } finally { await w.close(); }
      return fails;
    },
  },
  {
    name: 'link-meta',
    desc: '快捷方式的标签、描述、图标、颜色和智能收藏（HB-030）：在「修改网站」里加，存下来、刷新还在，图标和颜色显示出来；新加的记下时间；书签来源的模块不显示这几项、× 说清楚删的是 Chrome 书签、编辑时有书签标记；智能收藏按标签、网站、书签文件夹筛选，三种排序；命令面板能搜标签；上传图片缩成小图',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const ev = (js) => a.eval(`(async () => { ${js} })()`);
      const mod = `(() => { let f; walk(root, n => { if (n.type === 'shortcuts' && !f) f = n; }); return f; })()`;
      try {
        await a.front();
        await ev(`const f = ${mod}; f.source = 'list'; f.names = true; f.links = [{ title: 'GH', url: 'https://github.com/' }, { title: 'Mail', url: 'https://mail.example.com/' }]; save(); flushSave(); setEditing(true); await new Promise(r => setTimeout(r, 400));`);
        // ① 点名字打开「修改网站」，有标签、描述、图标和颜色
        const m1 = await ev(`const t = [...document.querySelectorAll('.tile[data-id] .name')].find(x => x.textContent === 'GH'); t.click(); await new Promise(r => setTimeout(r, 300));
          return { open: !document.querySelector('#modal').hidden, more: !document.querySelector('#fMore').hidden, unnamed: __hbA11y.unnamed().filter(x => /#modal|fIcon|fColor|fUp|fTags|fDesc/.test(x)) }`);
        want(m1.open && m1.more, '快捷方式的「修改网站」应该有标签、描述、图标和颜色：' + JSON.stringify(m1));
        want(!m1.unnamed.length, '对话框里有没有名字的控件：' + JSON.stringify(m1.unnamed));
        await ev(`const q = (s) => document.querySelector(s);
          q('#fTags').value = '工作, dev, DEV'; q('#fDesc').value = '写代码的地方';
          q('#fIcon').value = '🐙'; q('#fIcon').dispatchEvent(new Event('input'));
          q('#fColor').value = '#202020'; q('#fColor').dispatchEvent(new Event('input'));
          q('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 500));`);
        let L = await ev(`return ${mod}.links`);
        want(JSON.stringify(L[0]) === JSON.stringify({ title: 'GH', url: 'https://github.com/', tags: ['工作', 'dev'], desc: '写代码的地方', icon: '🐙', color: '#202020' }), '存下来的不对：' + JSON.stringify(L[0]));
        want(L[1].title === 'Mail' && !('tags' in L[1]), '别的网站不该变：' + JSON.stringify(L[1]));
        // ② 显示：自己的图标字、颜色、提示里有描述和标签；颜色上的字够清楚
        const t1 = await ev(`const a = document.querySelector('.tile[href="https://github.com/"]'); const i = a.querySelector('.icon');
          return { bg: getComputedStyle(i).backgroundColor, tl: i.querySelector('.tl.own')?.textContent, tip: a.title, low: __hbA11y.lowContrast(i) }`);
        want(t1.bg === 'rgb(32, 32, 32)' && t1.tl === '🐙', '图标和颜色没显示出来：' + JSON.stringify(t1));
        want(/写代码的地方/.test(t1.tip) && /#工作 #dev/.test(t1.tip), '提示里应该有描述和标签：' + t1.tip);
        // ③ 「清除」去掉图标和颜色；新加的网站记下时间
        await ev(`[...document.querySelectorAll('.tile[data-id] .name')].find(x => x.textContent === 'GH').click(); await new Promise(r => setTimeout(r, 200));
          document.querySelector('#fClear').click(); document.querySelector('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 300));
          document.querySelector('.tile.add').click(); await new Promise(r => setTimeout(r, 200));
          const q = (s) => document.querySelector(s); q('#fName').value = 'New'; q('#fUrl').value = 'new.example.com'; q('#fTags').value = 'dev';
          q('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 400));`);
        L = await ev(`return ${mod}.links`);
        want(!('icon' in L[0]) && !('color' in L[0]) && L[0].tags?.length === 2, '「清除」应该只去掉图标和颜色：' + JSON.stringify(L[0]));
        want(L[2]?.url === 'https://new.example.com' && typeof L[2].added === 'number' && L[2].tags?.[0] === 'dev', '新加的网站应该记下时间和标签：' + JSON.stringify(L[2]));
        // 再改一次名字：加入时间、标签不能丢
        await ev(`[...document.querySelectorAll('.tile[data-id] .name')].find(x => x.textContent === 'New').click(); await new Promise(r => setTimeout(r, 200));
          document.querySelector('#fName').value = 'New2'; document.querySelector('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 300));
          document.querySelector('#fName'); const f = ${mod}; f.links[2].title = 'New'; save(); render(); await new Promise(r => setTimeout(r, 300));`);
        const L2 = await ev(`return ${mod}.links[2]`);
        want(L2.added === L[2].added && L2.tags?.[0] === 'dev', '改名后加入时间和标签应该还在：' + JSON.stringify(L2));
        // ④ 刷新后还在
        await ev(`setEditing(false); flushSave(); await new Promise(r => setTimeout(r, 300)); location.reload();`).catch(() => {});
        await sleep2(1500); await a.eval(`__hbWaitReady(15000)`);
        L = await ev(`return ${mod}.links`);
        want(L[0]?.desc === '写代码的地方' && L[2]?.tags?.[0] === 'dev', '刷新后标签、描述应该还在：' + JSON.stringify(L));

        // ⑤ 命令面板能搜标签
        const pal = await ev(`openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = 'dev'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 400));
          const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); closePalette(); return rows`);
        want(pal.some(r => r.includes('github.com')) && pal.some(r => r.includes('new.example.com')), '命令面板搜标签 dev 应该找到 GH 和 New：' + JSON.stringify(pal));

        // ⑥ 智能收藏：另加一个模块，按标签、网站、书签文件夹筛选，三种排序；书签有标记
        await ev(`const f = ${mod}; const sm = { ...JSON.parse(JSON.stringify(f)), id: 'smart1', source: 'smart', links: [], smartTags: 'dev', smartHosts: '', smartBm: false, smartSort: 'order', limit: 0, names: true };
          const par = (function find(n) { if ((n.kids || []).includes(f)) return n; for (const k of n.kids || []) { const r = find(k); if (r) return r; } })(root);
          par.kids.splice(par.kids.indexOf(f) + 1, 0, sm); save(); flushSave(); render(); await new Promise(r => setTimeout(r, 500));`);
        const smart = (js) => ev(`const sm = (() => { let s; walk(root, n => { if (n.id === 'smart1') s = n; }); return s; })(); ${js}; save(); render(); await new Promise(r => setTimeout(r, 600));
          const box = document.querySelector('[data-id="smart1"]') || document.querySelector('#n-smart1') || [...document.querySelectorAll('.blk, .node, [data-node]')].find(x => x.dataset.node === 'smart1' || x.dataset.id === 'smart1');
          const tiles = [...(box || document).querySelectorAll('.tile')].filter(t => !t.closest('[data-id]') || true);
          return { found: !!box, tiles: tiles.map(t => t.querySelector('.name')?.textContent + (t.querySelector('.src-bm') ? '*' : '')), empty: box?.querySelector('.empty')?.textContent || '' }`);
        let r = await smart(``);
        want(r.found, '找不到智能收藏模块（测试的问题）');
        want(JSON.stringify(r.tiles) === JSON.stringify(['GH', 'New']), '按标签 dev：' + JSON.stringify(r));
        r = await smart(`sm.smartTags = '工作'; sm.smartBm = true`);
        want(r.tiles[0] === 'GH' && r.tiles.includes('Docs*') && r.tiles.includes('Board*') && r.tiles.every(t => t === 'GH' || t.endsWith('*')), '标签「工作」+ 书签（文件夹名当标签），书签要有标记：' + JSON.stringify(r.tiles));
        r = await smart(`sm.smartTags = ''; sm.smartHosts = 'example.org'; sm.smartBm = true`);
        want(r.tiles.length && r.tiles.every(t => /Docs|Board|Wiki/.test(t)), '按网站 example.org：' + JSON.stringify(r.tiles));
        r = await smart(`sm.smartHosts = ''; sm.smartBm = false; sm.smartSort = 'recent'`);
        want(r.tiles[0] === 'New', '最近添加的在前：' + JSON.stringify(r.tiles));
        r = await smart(`sm.smartSort = 'visits'; chrome.history = { search: async () => [{ url: 'https://mail.example.com/', visitCount: 9 }, { url: 'https://new.example.com', visitCount: 3 }] }`);
        want(JSON.stringify(r.tiles.slice(0, 2)) === JSON.stringify(['Mail', 'New']), '访问多的在前：' + JSON.stringify(r.tiles));
        r = await smart(`sm.smartSort = 'order'; sm.smartTags = '没有这个标签'`);
        want(!r.tiles.length && /没有符合规则的网站/.test(r.empty), '没有符合的应该说明：' + JSON.stringify(r));
        // 编辑时智能收藏不能加减（没有 + 和 ×），有说明
        const se = await ev(`setEditing(true); await new Promise(r => setTimeout(r, 500)); const box = document.querySelector('[data-id="smart1"]');
          const sm = (() => { let s; walk(root, n => { if (n.id === 'smart1') s = n; }); return s; })(); sm.smartTags = 'dev'; render(); await new Promise(r => setTimeout(r, 500));
          const b2 = document.querySelector('[data-id="smart1"]'); return { add: !!b2?.querySelector('.tile.add'), del: !!b2?.querySelector('.del'), hint: b2?.querySelector('.sc-hint')?.textContent || '' }`);
        want(!se.add && !se.del && /按规则自动列出/.test(se.hint), '编辑时智能收藏不该能加减，应有说明：' + JSON.stringify(se));

        // ⑦ 来源改成书签：对话框没有附加信息；× 说清楚删的是 Chrome 书签；编辑时有书签标记，不编辑时没有
        const bm = await ev(`const f = ${mod}; f.source = 'bookmarks'; f.folder = ''; save(); render(); await new Promise(r => setTimeout(r, 600));
          const box = document.querySelector('[data-id="' + f.id + '"]'); const t = box.querySelector('.tile[data-id]');
          const out = { del: t.querySelector('.del')?.title, badge: !!t.querySelector('.src-bm') };
          t.querySelector('.name').click(); await new Promise(r => setTimeout(r, 200)); out.more = !document.querySelector('#fMore').hidden; closeModal();
          setEditing(false); await new Promise(r => setTimeout(r, 500)); out.badgeView = !!document.querySelector('[data-id="' + f.id + '"] .src-bm'); return out`);
        want(bm.del === '从 Chrome 书签里删除' && bm.badge && !bm.more && !bm.badgeView, '书签来源的模块：' + JSON.stringify(bm));

        // ⑧ 上传图片：缩成不超过 6000 字符的小图
        const up = await ev(`const f = ${mod}; f.source = 'list'; save(); setEditing(true); render(); await new Promise(r => setTimeout(r, 500));
          [...document.querySelectorAll('.tile[data-id] .name')].find(x => x.textContent === 'Mail').click(); await new Promise(r => setTimeout(r, 200));
          let cap; const orig = HTMLInputElement.prototype.click; HTMLInputElement.prototype.click = function () { if (this.type === 'file') cap = this; else orig.call(this); };
          document.querySelector('#fUp').click(); HTMLInputElement.prototype.click = orig;
          const c = document.createElement('canvas'); c.width = c.height = 400; const g = c.getContext('2d'); const im = g.createImageData(400, 400); let x = 7; for (let i = 0; i < im.data.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; im.data[i] = i % 4 === 3 ? 255 : x & 255; } g.putImageData(im, 0, 0); // 杂点图：大尺寸压缩后超过 6000 字符，要缩小才行
          const blob = await new Promise(r => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'i.png', { type: 'image/png' }));
          // 64 px 压出来太大（假装 7000 字符）：应该退到 48 px
          const enc = HTMLCanvasElement.prototype.toDataURL; let sizes = [];
          HTMLCanvasElement.prototype.toDataURL = function (t, q) { sizes.push(this.width); return this.width === 64 ? 'data:' + t + ';base64,' + 'A'.repeat(7000) : enc.call(this, t, q); };
          cap.files = dt.files; cap.dispatchEvent(new Event('change')); await new Promise(r => setTimeout(r, 800));
          HTMLCanvasElement.prototype.toDataURL = enc;
          const prev = document.querySelector('#fPrev img')?.src || '';
          const dim = await new Promise(r => { const im = new Image(); im.onload = () => r(im.naturalWidth); im.onerror = () => r(0); im.src = prev; });
          document.querySelector('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 400));
          const l = f.links.find(x => x.title === 'Mail'); return { prev: prev.slice(0, 22), icon: (l.icon || '').slice(0, 22), len: (l.icon || '').length, dim, sizes: [...new Set(sizes)], shown: !!document.querySelector('.tile[href="https://mail.example.com/"] img.own') }`);
        want(/^data:image\/(webp|png)/.test(up.icon) && up.len <= 6000 && up.shown && up.prev === up.icon, '上传的图片应该缩小后存下并显示：' + JSON.stringify(up));
        want(up.dim === 48 && up.sizes.join() === '64,48', '64 px 太大时应该退到 48 px：' + JSON.stringify(up));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错：' + JSON.stringify(a.errors?.slice(0, 3)));
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'link-groups',
    desc: '入口组（HB-031）：编辑面板「新建入口组」，从模块的网站里加、手动加、上移、去掉，最多 12 个；打开前列出、可以勾掉、数字跟着变，只开勾选的、不关标签页，第一个在前台；新窗口；Esc、点外面关；Tab 留在对话框里；不能打开的网址勾不上；命令面板能找到；删除可以撤销；刷新还在',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const ev = (js) => a.eval(`(async () => { ${js} })()`);
      const key = async (k, code, vk, mods = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await a.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); await sleep2(120); };
      const mod = `(() => { let f; walk(root, n => { if (n.type === 'shortcuts' && !f) f = n; }); return f; })()`;
      const dlg = () => ev(`const c = document.querySelector('.gcard'); if (!c) return null; return { title: c.querySelector('h3').textContent, rows: [...c.querySelectorAll('.glist li')].map(li => (li.querySelector('input').checked ? '+' : '-') + (li.querySelector('input').disabled ? '!' : '') + li.querySelector('.gt').textContent),
        go: [...c.querySelectorAll('.row button')].pop().textContent, goOff: [...c.querySelectorAll('.row button')].pop().disabled, inDlg: c.contains(document.activeElement), modal: c.getAttribute('aria-modal'), role: c.getAttribute('role') }`);
      try {
        await a.front();
        const id = await ev(`const f = ${mod}; f.source = 'list'; f.names = true; f.groups = undefined; delete f.groups;
          f.links = [{ title: 'GH', url: 'https://github.com/' }, { title: 'Mail', url: 'https://mail.example.com/' }, { title: 'Docs', url: 'https://docs.example.org/' }];
          save(); flushSave(); setEditing(true); await new Promise(r => setTimeout(r, 300)); selId = null; select(f.id); await new Promise(r => setTimeout(r, 400)); return f.id;`);
        // ① 编辑面板里「新建入口组」
        const opened = await ev(`const btn = [...document.querySelectorAll('#side button')].find(x => x.textContent === '新建入口组'); if (!btn) return 'no button'; btn.click(); await new Promise(r => setTimeout(r, 200));
          return { title: document.querySelector('.gcard h3')?.textContent, focus: document.activeElement?.placeholder, unnamed: __hbA11y.unnamed().filter(x => !/#side|tile|\.del/.test(x)) }`);
        want(opened.title === '新建入口组' && opened.focus === '比如：开始工作', '应该打开「新建入口组」，焦点在名称：' + JSON.stringify(opened));
        want(!opened.unnamed?.length, '对话框里有没有名字的控件：' + JSON.stringify(opened.unnamed));
        await ev(`const c = document.querySelector('.gcard'); c.querySelector('.glabel input').value = '开始工作';
          const sel = c.querySelector('.gadd select'); for (const v of ['0', '1']) { sel.value = v; sel.dispatchEvent(new Event('change')); }
          [...c.querySelectorAll('.gadd button')][0].click(); const rows = c.querySelectorAll('.gedit li'); const last = rows[rows.length - 1];
          last.querySelector('.gti').value = 'Board'; last.querySelector('.gur').value = 'board.example.org';
          last.querySelectorAll('.gb')[0].click(); await new Promise(r => setTimeout(r, 50));`);
        // 空行：加一行不填，保存时去掉
        await ev(`const c = document.querySelector('.gcard'); [...c.querySelectorAll('.gadd button')][0].click(); [...c.querySelectorAll('.row button')].pop().click(); await new Promise(r => setTimeout(r, 400));`);
        let G = await ev(`return ${mod}.groups`);
        want(G?.length === 1 && G[0].title === '开始工作' && JSON.stringify(G[0].links) === JSON.stringify([{ title: 'GH', url: 'https://github.com/' }, { title: 'Board', url: 'https://board.example.org' }, { title: 'Mail', url: 'https://mail.example.com/' }]),
          '存下来的入口组不对（从模块里加、手动加补 https、上移、空行去掉）：' + JSON.stringify(G));
        // ② 最多 12 个
        // 编辑时点对话框里的文字（焦点回到页面）再按 Esc：只关对话框，不退出编辑
        await ev(`openGroupEdit(${mod}, ${mod}.groups[0]); await new Promise(r => setTimeout(r, 100)); document.querySelector('.gcard h3').dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); document.activeElement.blur();`);
        await key('Escape', 'Escape', 27); await sleep2(300);
        const esc1 = await ev(`return { dlg: !!document.querySelector('.gcard'), editing }`);
        want(!esc1.dlg && esc1.editing, '编辑时按 Esc 应该只关对话框：' + JSON.stringify(esc1));
        const cap = await ev(`openGroupEdit(${mod}, ${mod}.groups[0]); await new Promise(r => setTimeout(r, 100)); const c = document.querySelector('.gcard'); const add = [...c.querySelectorAll('.gadd button')][0];
          for (let i = 0; i < 15; i++) add.click(); const out = { rows: c.querySelectorAll('.gedit li').length, off: add.disabled, msg: c.querySelector('[role=status]').textContent }; closeGroupDlg(); return out;`);
        want(cap.rows === 12 && cap.off && /最多 12 个/.test(cap.msg), '一个入口组最多 12 个网页：' + JSON.stringify(cap));
        want(JSON.stringify(await ev(`return ${mod}.groups[0].links.length`)) === '3', '取消编辑不该改动');

        // ③ 不在编辑时：点入口组 → 打开前确认
        await ev(`setEditing(false); await new Promise(r => setTimeout(r, 400)); window.__hbOpened = [];`);
        const tile = await ev(`const t = document.querySelector('.tile.group'); return t ? { label: t.getAttribute('aria-label'), n: t.querySelector('.gcount').textContent, role: t.getAttribute('role') } : null`);
        want(tile?.n === '3' && tile.role === 'button' && /开始工作：打开 3 个网页/.test(tile.label), '入口组的图标不对：' + JSON.stringify(tile));
        await ev(`document.querySelector('.tile.group').focus(); document.querySelector('.tile.group').click(); await new Promise(r => setTimeout(r, 200));`);
        let d = await dlg();
        want(d && d.title === '打开「开始工作」' && JSON.stringify(d.rows) === '["+GH","+Board","+Mail"]' && d.go === '打开 3 个' && d.modal === 'true' && d.role === 'dialog', '打开前应该列出要开的网页：' + JSON.stringify(d));
        // Tab 留在对话框里
        for (let i = 0; i < 8; i++) await key('Tab', 'Tab', 9);
        d = await dlg(); want(d.inDlg, '按 Tab 焦点跑出了对话框');
        // 勾掉 Mail，数字跟着变；点打开：只开勾选的，第一个在前台
        await ev(`const cb = [...document.querySelectorAll('.glist li')].find(li => li.textContent.includes('Mail')).querySelector('input'); cb.click(); await new Promise(r => setTimeout(r, 50));`);
        d = await dlg(); want(d.go === '打开 2 个', '勾掉一个后应该是「打开 2 个」：' + d.go);
        const tabs0 = await ev(`window.__act = []; const orig = chrome.tabs.create; chrome.tabs.create = (o) => { __act.push(o.active); return orig(o); }; [...document.querySelectorAll('.gcard .row button')].pop().click(); await new Promise(r => setTimeout(r, 400));
          chrome.tabs.create = orig; return { opened: window.__hbOpened, act: __act, dlg: !!document.querySelector('.gcard'), toast: H.toast(), focusBack: document.activeElement?.classList.contains('group') }`.replace('H.toast()', `[...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')`));
        want(JSON.stringify(tabs0.opened) === '["https://github.com/","https://board.example.org"]' && JSON.stringify(tabs0.act) === '[true,false]', '应该只开勾选的两个，第一个在前台：' + JSON.stringify(tabs0));
        want(!tabs0.dlg && /已打开 2 个网页/.test(tabs0.toast), '打开后对话框关掉、提示：' + JSON.stringify(tabs0));
        want(tabs0.focusBack, '关掉后焦点应该回到入口组');
        // ④ 新窗口；Enter 直接打开
        await ev(`window.__hbOpened = []; window.__hbWindows = []; document.querySelector('.tile.group').click(); await new Promise(r => setTimeout(r, 200)); document.querySelector('.gwin input').click();`);
        await ev(`document.querySelector('.gwin input').focus();`); await key('Enter', 'Enter', 13); await sleep2(300);
        const w = await ev(`return { win: window.__hbWindows, tabs: window.__hbOpened, dlg: !!document.querySelector('.gcard') }`);
        want(JSON.stringify(w.win) === '[["https://github.com/","https://board.example.org","https://mail.example.com/"]]' && !w.tabs.length && !w.dlg, '在新窗口里打开（Enter）：' + JSON.stringify(w));
        // ⑤ Esc、点外面关掉，什么都不开
        await ev(`window.__hbOpened = []; document.querySelector('.tile.group').click(); await new Promise(r => setTimeout(r, 200));`);
        await key('Escape', 'Escape', 27); await sleep2(300);
        let closed = await ev(`return { dlg: !!document.querySelector('.gcard'), opened: window.__hbOpened.length, editing }`);
        want(!closed.dlg && !closed.opened && !closed.editing, 'Esc 应该只关对话框：' + JSON.stringify(closed));
        await ev(`document.querySelector('.tile.group').click(); await new Promise(r => setTimeout(r, 200)); document.querySelector('.gcard').parentNode.click(); await new Promise(r => setTimeout(r, 300));`);
        closed = await ev(`return { dlg: !!document.querySelector('.gcard'), opened: window.__hbOpened.length }`);
        want(!closed.dlg && !closed.opened, '点对话框外面应该关掉：' + JSON.stringify(closed));
        // ⑥ 不能打开的网址：勾不上
        await ev(`${mod}.groups[0].links.push({ title: 'Local', url: 'file:///tmp/x' }); save(); render(); await new Promise(r => setTimeout(r, 300)); document.querySelector('.tile.group').click(); await new Promise(r => setTimeout(r, 200));`);
        d = await dlg(); want(d.rows[3] === '-!Local' && d.go === '打开 3 个', 'file:// 应该勾不上：' + JSON.stringify(d));
        await key('Escape', 'Escape', 27);
        // ⑦ 命令面板
        const pal = await ev(`closeGroupDlg(); openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = '开始工作'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 400));
          const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); return rows`);
        want(pal.some(r => r.includes('打开入口组「开始工作」')), '命令面板应该能找到入口组：' + JSON.stringify(pal));
        await ev(`[...document.querySelectorAll('.pal .sg')].find(x => x.textContent.includes('打开入口组「开始工作」')).click(); await new Promise(r => setTimeout(r, 300));`);
        d = await dlg(); want(d?.title === '打开「开始工作」', '命令面板里选了应该弹出打开前的确认：' + JSON.stringify(d));
        await key('Escape', 'Escape', 27);
        // ⑧ 刷新还在；编辑时删除，可以撤销
        await ev(`flushSave(); location.reload();`).catch(() => {}); await sleep2(1500); await a.eval(`__hbWaitReady(15000)`);
        G = await ev(`return ${mod}.groups`);
        want(G?.[0]?.title === '开始工作' && G[0].links.length === 4, '刷新后入口组应该还在：' + JSON.stringify(G));
        const del = await ev(`setEditing(true); await new Promise(r => setTimeout(r, 400)); document.querySelector('.tile.group .del').click(); await new Promise(r => setTimeout(r, 300));
          const after = (${mod}.groups || []).length; undo(); await new Promise(r => setTimeout(r, 300)); return { after, back: (${mod}.groups || []).length }`);
        want(del.after === 0 && del.back === 1, '删除入口组应该能撤销：' + JSON.stringify(del));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'space-auto',
    desc: '按时间切换空间（HB-032）：默认关闭；在「更多 › 工作空间」打开（默认工作日 9–18 点换到另一个空间），编辑时不换、退出后换；「换回来」后保留（刷新也不换）；到点自动换；打开时时段变了先换好；编辑中没保存的改动换之前存好、编辑时不换；开着对话框不换；另一个标签页跟着、不重复换；星期按钮 aria-pressed、至少一天；没有无名控件',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) { fails.push(msg); } };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (p, js) => JSON.parse(await p.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (p, js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const CLOCK = `(() => { const R = Date; window.__RealDate = R; const off = () => +(localStorage.getItem('__hbClockOff') || 0);
        class D extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off()); } static now() { return R.now() + off(); } }
        window.Date = D; })();`;
      // 2027-06-07 是星期一；时钟只往前走
      const setClock = (p, day, h, m, sec = 0) => p.eval(`(() => { const R = window.__RealDate || Date; localStorage.setItem('__hbClockOff', String(new R(2027, 5, ${day}, ${h}, ${m}, ${sec}).getTime() - R.now())); })()`);
      const vis = (p) => p.eval(`document.dispatchEvent(new Event('visibilitychange'))`);
      const st = (p) => J(p, `return { shown, last: spaces.auto?.last ?? null, on: spaces.auto?.on ?? null, stored: __hbMock.local.spaces?.auto ?? null, sl: __hbMock.local.layout?.space || 'default', toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|') }`);
      const reload = async (p) => { await p.eval(`flushSave(); location.reload()`).catch(() => {}); await sleep2(800); await until(p, `typeof __hbWaitReady === 'function'`, 15000); await p.eval(`__hbWaitReady(15000)`); await sleep2(300); };
      const clearToasts = (p) => p.eval(`document.querySelectorAll('.toast').forEach(t => t.remove())`);
      try {
        await a.addInit(CLOCK);
        await setClock(a, 7, 8, 0);
        await openHomebase(b, origin, { page: a }); await a.front();
        // 准备第二个空间「工作」，回到默认空间
        const work = await J(a, `await createSpace(false); spaceNaming = null; await putSpaces(HBSpaces.rename(spaces, shown, '工作')); const id = shown; setEditing(false); await goSpace('default', { quiet: true }); return id;`);
        // A. 默认关闭
        await setClock(a, 7, 10, 0); await vis(a); await sleep2(300);
        let S = await st(a);
        want(S.shown === 'default' && S.stored === null, '默认应该关闭、不写进索引：' + JSON.stringify(S));
        // B. 打开：编辑时不换
        const panel = await J(a, `setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 200));
          const f = [...document.querySelectorAll('#sideBody .f')].find(x => x.firstElementChild?.textContent === '自动换空间'); if (!f) return 'no toggle';
          f.querySelector('button, input').click(); await new Promise(r => setTimeout(r, 300));
          return { rules: spaces.auto.rules, status: document.querySelector('.auto-box [role=status]')?.textContent, pressed: [...document.querySelectorAll('.auto-day')].map(x => x.getAttribute('aria-pressed') === 'true' ? 1 : 0).join(''),
            unnamed: __hbA11y.unnamed(), low: __hbA11y.lowContrast(document.querySelector('.auto-box')) }`);
        want(panel.rules?.length === 1 && panel.rules[0].space === work && panel.rules[0].from === '09:00' && JSON.stringify(panel.rules[0].days) === '[1,2,3,4,5]', '打开后应该有一条默认规则：' + JSON.stringify(panel));
        want(panel.pressed === '1111100', '星期按钮（一到日）的 aria-pressed 不对：' + panel.pressed);
        want(/现在符合规则 1：「工作」/.test(panel.status || ''), '应该写出现在的时段：' + panel.status);
        want(!panel.unnamed?.length && !panel.low?.length, '设置里有没名字的控件或对比度不够：' + JSON.stringify([panel.unnamed, panel.low]));
        await vis(a); await sleep2(300);
        S = await st(a); want(S.shown === 'default', '编辑时不该换：' + JSON.stringify(S));
        // 星期按钮：点掉星期一，再点回来；全点掉时提示至少一天
        const days = await J(a, `const btn = (i) => document.querySelectorAll('.auto-day')[i]; btn(0).click(); await new Promise(r => setTimeout(r, 200)); const d1 = spaces.auto.rules[0].days.join('');
          btn(0).click(); await new Promise(r => setTimeout(r, 200)); const d2 = spaces.auto.rules[0].days.join('');
          for (const i of [1, 2, 3, 4]) { btn(i).click(); await new Promise(r => setTimeout(r, 150)); }
          btn(0).click(); await new Promise(r => setTimeout(r, 150));
          return { d1, d2, d3: spaces.auto.rules[0].days.join(''), toast: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|') }`);
        want(days.d1 === '2345' && days.d2 === '12345' && days.d3 === '1' && /至少要选一天/.test(days.toast), '星期按钮不对：' + JSON.stringify(days));
        await J(a, `const btn = (i) => document.querySelectorAll('.auto-day')[i]; for (const i of [1, 2, 3, 4]) { btn(i).click(); await new Promise(r => setTimeout(r, 150)); } return 1`);
        await clearToasts(a);
        // C. 退出编辑：换到「工作」，提示里有「换回来」
        await a.eval(`setEditing(false)`);
        want(await until(a, `shown === ${JSON.stringify(work)}`), '退出编辑后没换');
        S = await st(a);
        want(S.shown === work && S.sl === work && S.stored?.last === S.last && S.last && /已按时间规则换到「工作」/.test(S.toasts), '退出编辑后应该换到「工作」：' + JSON.stringify(S));
        // D. 换回来：保留到下一个时段，刷新也不换
        await a.eval(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '换回来').click()`);
        want(await until(a, `shown === 'default'`), '「换回来」没换回去');
        S = await st(a); want(/已换回来，到下一个时段前不会再自动换/.test(S.toasts), '「换回来」后应该说明到下一个时段前不再换：' + S.toasts);
        await clearToasts(a); await vis(a); await sleep2(400);
        S = await st(a); want(S.shown === 'default', '「换回来」后不该又换过去：' + JSON.stringify(S));
        await reload(a);
        S = await st(a); want(S.shown === 'default', '刷新后也不该换（手动换的保留到下一个时段）：' + JSON.stringify(S));
        // 改了规则（点上星期六再点掉）：退出编辑后按规则重新换
        await J(a, `setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 200)); for (let k = 0; k < 2; k++) { document.querySelectorAll('.auto-day')[5].click(); await new Promise(r => setTimeout(r, 200)); } return 1`);
        await a.eval(`setEditing(false)`);
        want(await until(a, `shown === ${JSON.stringify(work)}`), '改了规则、退出编辑后应该按规则换');
        await a.eval(`goSpace('default', { quiet: true })`); await until(a, `shown === 'default'`);
        // E. 到点自动换：18:00 其余时间（不换），第二天 8:59:57 → 9:00 定时器换到「工作」
        await setClock(a, 7, 18, 30); await vis(a); await sleep2(400);
        S = await st(a); want(S.shown === 'default' && S.last === 'rest', '其余时间不换、记下时段：' + JSON.stringify(S));
        await setClock(a, 8, 8, 59, 57); await vis(a);
        const timed = await until(a, `shown === ${JSON.stringify(work)}`, 7000);
        want(timed, '到 9:00 应该自动换到「工作」' + JSON.stringify(await J(a, `return { busy: autoBusy(), act: document.activeElement?.tagName + '.' + document.activeElement?.className, now: new Date().toString().slice(0, 24), hidden: document.hidden, auto: spaces.auto, shown, editing, modal: $('#modal').hidden, pal: !!pal, menus: menus.length, due: HBSpaces.autoDue(spaces) }`)));
        // F. 编辑中没保存的改动：编辑时到点不换；退出编辑时先存好再换
        await a.eval(`spaces.auto.rest = 'default'; putSpaces({ ...spaces, auto: { ...spaces.auto, rest: 'default' } })`); await sleep2(200);
        await a.eval(`setEditing(true); page.title = '工作的标题'; save();`);
        await setClock(a, 8, 18, 1); await vis(a); await sleep2(400);
        S = await st(a); want(S.shown === work, '编辑时不该换：' + JSON.stringify(S));
        await a.eval(`setEditing(false)`);
        await until(a, `shown === 'default'`);
        const kept = await J(a, `return { shown, title: spaces.data[${JSON.stringify(work)}]?.page?.title, here: page.title }`);
        want(kept.shown === 'default' && kept.title === '工作的标题', '换之前应该存好编辑中的改动：' + JSON.stringify(kept));
        // 空的搜索框有焦点（新标签页默认如此）不算正在输入
        const sfoc = await J(a, `const i = document.querySelector('input[type=search], .search input, #q'); i?.focus(); return { tag: document.activeElement?.tagName, empty: document.activeElement?.value === '' }`);
        want(sfoc.tag === 'INPUT' && sfoc.empty, '没找到搜索框：' + JSON.stringify(sfoc));
        await setClock(a, 9, 8, 30); await vis(a); await sleep2(300); // 星期三早上：其余时间，换回默认空间
        await J(a, `document.querySelector('input[type=search], .search input, #q').focus(); return 1`);
        await setClock(a, 9, 9, 0, 30); await vis(a);
        want(await until(a, `shown === ${JSON.stringify(work)}`), '空的搜索框有焦点时也应该换');
        await a.eval(`goSpace('default', { quiet: true })`); await until(a, `shown === 'default'`);
        await setClock(a, 9, 9, 0, 40);
        // G. 开着对话框（修改网站）不换；关掉后再看才换
        await setClock(a, 10, 9, 1);
        await a.eval(`$('#modal').hidden = false`); await vis(a); await sleep2(400);
        S = await st(a); want(S.shown === 'default', '开着对话框时不该换：' + JSON.stringify(S));
        await a.eval(`closeModal()`); await sleep2(300); await vis(a);
        want(await until(a, `shown === ${JSON.stringify(work)}`), '关掉对话框后应该换');
        // 输入框里有焦点时不换
        await setClock(a, 10, 18, 2);
        await a.eval(`(() => { const i = document.createElement('input'); i.id = '__t'; document.body.append(i); i.focus(); i.value = '还没打完'; })()`); await vis(a); await sleep2(400);
        S = await st(a); want(S.shown === work, '正在输入时不该换：' + JSON.stringify(S));
        await a.eval(`document.getElementById('__t').remove(); document.body.focus()`); await vis(a);
        want(await until(a, `shown === 'default'`), '输入完再看应该换');
        // H. 另一个标签页：跟着换，不重复换
        const { page: c } = await openHomebase(b, origin, { context: a.ctx }); await c.addInit(CLOCK); await openHomebase(b, origin, { page: c });
        await setClock(a, 11, 9, 3); await a.front(); await clearToasts(a); await vis(a);
        await until(a, `shown === ${JSON.stringify(work)}`);
        await c.front(); await vis(c); await until(c, `shown === ${JSON.stringify(work)}`); await sleep2(500);
        // 这个标签页内存里的时段是旧的（存储的消息还没到）：换之前重新读存储，不再换一次
        const stale = await J(c, `await goSpace('default', { quiet: true }); spaces = { ...spaces, auto: { ...spaces.auto, last: 'rest' } }; await checkAuto(); await new Promise(r => setTimeout(r, 300)); return { shown, toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|') }`);
        want(stale.shown === 'default' && !/已按时间规则/.test(stale.toasts), '换之前应该重新读存储，别的标签页换过就不再换：' + JSON.stringify(stale));
        await J(c, `await goSpace(${JSON.stringify(work)}, { quiet: true }); return 1`);
        const two = await J(c, `return { shown, toasts: [...document.querySelectorAll('.toast')].map(t => t.textContent).join('|'), last: spaces.auto.last }`);
        want(two.shown === work && !/已按时间规则/.test(two.toasts), '另一个标签页应该跟着换、不自己再换：' + JSON.stringify(two));
        await c.close();
        // I. 打开新标签页时时段变了：先换好再画
        await a.front(); await setClock(a, 11, 18, 4);
        await reload(a);
        S = await st(a); want(S.shown === 'default' && /已按时间规则换到/.test(S.toasts), '打开时应该先换好：' + JSON.stringify(S));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'import-preview',
    desc: '导入前预览和撤销（HB-036）：「导入配置」先显示导入后会变什么（模块增减、会被换掉的便签和城市、外观、新加的空间、背景图），焦点在「导入」、没有无名控件；取消、坏文件、写入失败都不改存储和页面；和现在一样的文件说不会变；导入后「更多」里有「撤销上次导入」，刷新后还在；撤销换回导入前（含预览打开后才做的改动），再点是恢复导入',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      let { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await a.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join(' | ')`;
      const feed = (obj) => a.eval(`(() => { document.querySelectorAll('.toast').forEach(t => t.remove()); importCfg(); const fp = document.querySelector('#filePick'), dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(typeof obj === 'string' ? obj : JSON.stringify(obj))}], 'x.json')); fp.files = dt.files; fp.onchange(); return 1; })()`);
      const dlg = () => J(`const c = ${card}; if (!c) return null; return { title: c.querySelector('h3').textContent, changes: [...c.querySelectorAll('.imp-changes li')].map(x => (x.classList.contains('warn') ? '!' : '') + x.textContent), focus: document.activeElement?.textContent, unnamed: __hbA11y.unnamed(c), low: __hbA11y.lowContrast(c) }`);
      const press = (label) => a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === ${JSON.stringify(label)}).click()`);
      const stored = () => a.eval(`JSON.stringify((({ layout, bgImage, avatarImage, myTpl, myThemes, spaces, shelf }) => ({ layout: layout && { page: layout.page, root: layout.root }, bgImage, avatarImage, myTpl, myThemes, spaces, shelf }))(__hbMock.local))`);
      const noteText = () => a.eval(`(() => { const t = []; walk(root, n => { if (n.type === 'note') t.push(n.text || ''); }); return t.join('|'); })()`);
      const undoBtn = () => J(`setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 200)); return [...document.querySelectorAll('#sideBody button')].map(x => x.textContent).find(t => /上次导入|撤销的导入/.test(t)) || null`);
      try {
        await a.front();
        await J(`let n0; walk(root, n => { if (n.type === 'note' && !n0) n0 = n; }); if (!n0) { n0 = mk('note'); (findRole('main') || root).kids.push(n0); } n0.text = '买菜';
          (findRole('main') || root).kids.push(mk('weather', { city: '杭州' })); page.mode = 'light'; bgImage = ''; save(); flushSave(); render(); await new Promise(r => setTimeout(r, 400)); return 1`);
        const mine = await J(`let blob = null; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); }; try { exportCfg(); } finally { URL.createObjectURL = oc; } return JSON.parse(await blob.text())`);
        // 别人的备份：没有便签内容和天气，深色，多一个空间，有背景图
        const other = JSON.parse(JSON.stringify(mine));
        const strip = (n) => { if (n.type === 'note') n.text = '别人的'; if (Array.isArray(n.kids)) n.kids = n.kids.filter(k => k.type !== 'weather').map(k => (strip(k), k)); };
        strip(other.root); other.page.mode = 'dark'; other.bgImage = 'data:image/png;base64,iVBORw0KGgo=';
        if (other.spaces) other.spaces.list.push({ id: 'sp-r', name: '研究', at: 1 });
        const s0 = await stored(), t0 = await noteText();
        // A. 预览
        await feed(other); await until(card);
        let d = await dlg();
        want(d?.title === '导入配置' && d.focus === '导入', '预览对话框的标题和焦点：' + JSON.stringify(d && [d.title, d.focus]));
        const ch = (d?.changes || []).join(' / ');
        for (const re of [/模块：\d+ 个 → \d+ 个.*去掉 天气/, /!现在的这些内容会被换掉：.*自己写的内容 \d+ 处.*天气的城市/, /外观会变：明暗模式/, /会加上这些工作空间：研究/, /背景图片会加上/]) want(re.test(ch), '预览应该写出：' + re + ' 在 ' + ch);
        want(d && !d.unnamed.length && !d.low.length, '预览没有无名控件、对比度够：' + JSON.stringify(d && [d.unnamed, d.low]));
        // B. 取消不改
        await press('取消'); await sleep2(400);
        want(await stored() === s0 && await noteText() === t0, '取消后存储和页面都不该变');
        // C. 坏文件：不弹预览，不改
        await feed({ app: 'Homebase', v: 4, root: 5 }); await sleep2(500);
        want(!(await a.eval(`!!${card}`)) && /导入失败/.test(await a.eval(toasts)) && await stored() === s0, '坏文件直接说失败、不改：' + await a.eval(toasts));
        await feed('{not json'); await sleep2(500);
        want(!(await a.eval(`!!${card}`)) && await stored() === s0, '不是 JSON 也不改');
        // D. 和现在一样
        await feed(mine); await until(card); d = await dlg();
        want(d?.changes.length === 1 && /不会改变什么/.test(d.changes[0]), '一样的文件要说不会变：' + JSON.stringify(d?.changes));
        await press('取消'); await sleep2(300);
        // E. 写入失败：存储和页面都不变，没有撤销按钮
        want(await undoBtn() === null, '还没导入过时不该有撤销按钮');
        await feed(other); await until(card);
        await a.eval(`(() => { const os = chrome.storage.local.set; chrome.storage.local.set = function () { chrome.storage.local.set = os; return Promise.reject(new Error('QUOTA_BYTES quota exceeded')); }; return 1; })()`);
        await press('导入'); await sleep2(600);
        want(/导入失败/.test(await a.eval(toasts)) && await stored() === s0 && await noteText() === t0 && await a.eval(`page.mode`) === 'light', '写入失败时什么都不该变：' + await a.eval(toasts));
        want(await undoBtn() === null, '写入失败后不该有撤销按钮');
        // F. 预览开着时又改了：撤销要换回改过的
        await feed(other); await until(card);
        await a.eval(`(() => { walk(root, n => { if (n.text === '买菜') n.text = '买菜和水果'; }); save(); flushSave(); return 1; })()`);
        await press('导入');
        want(await until(`/已导入/.test(${toasts})`) && await a.eval(`page.mode`) === 'dark' && !(await noteText()).includes('买菜'), '确认后应该导入');
        let u = await undoBtn();
        want(/^撤销上次导入 · /.test(u || ''), '导入后「更多」里要有撤销：' + u);
        // G. 刷新后还在
        await a.eval(`location.reload()`).catch(() => {}); await sleep2(2500);
        u = await undoBtn();
        want(/^撤销上次导入/.test(u || ''), '刷新后撤销按钮还在：' + u);
        await J(`[...document.querySelectorAll('#sideBody button')].find(x => /撤销上次导入/.test(x.textContent)).click(); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(await noteText() === t0.replace('买菜', '买菜和水果') && await a.eval(`page.mode`) === 'light' && /已撤销导入/.test(await a.eval(toasts)), '撤销要换回导入前（包括预览开着时的改动）：' + await noteText());
        want(await a.eval(`!spaces.list.some(x => x.name === '研究') && !bgImage`), '撤销后空间和背景图也换回');
        u = await undoBtn();
        want(/^恢复刚才撤销的导入/.test(u || ''), '撤销后按钮变成恢复：' + u);
        await J(`[...document.querySelectorAll('#sideBody button')].find(x => /恢复刚才撤销的导入/.test(x.textContent)).click(); await new Promise(r => setTimeout(r, 600)); return 1`);
        want(await a.eval(`page.mode`) === 'dark' && /已恢复刚才撤销的导入/.test(await a.eval(toasts)) && /^撤销上次导入/.test(await undoBtn() || ''), '再点是恢复导入');
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'share-export',
    desc: '分享布局（HB-035）：「更多」里的「分享布局…」先预览（对话框有名字、焦点在名称框、没有无名控件），列出会去掉和会留下的；默认不含便签、待办、文字、网站、城市、头像、订阅地址、标签页标题、背景图，网址里的 token 不会出现；勾「保留网站」后带上网站但去掉密钥参数；可以不带 CSS；文件是布局模板；完整备份照样什么都带；别人导入分享的布局后自己的内容不在，撤销导入能换回；命令面板里有',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await a.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const grab = (call) => J(`let blob = null; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); }; try { ${call}; } finally { URL.createObjectURL = oc; } return blob ? JSON.parse(await blob.text()) : null`);
      const card = `document.querySelector('.overlay:not([inert]) .gcard')`;
      const pv = () => J(`const c = ${card}; if (!c) return null; const [g, k] = [...c.querySelectorAll('.share-pv ul')].map(u => [...u.querySelectorAll('li')].map(x => x.textContent)); return { title: c.querySelector('h3').textContent, gone: g, keep: k, focus: document.activeElement === c.querySelector('.glabel input'), boxes: [...c.querySelectorAll('.gopt input')].map(x => x.checked), unnamed: __hbA11y.unnamed(c), low: __hbA11y.lowContrast(c) }`);
      const SECRETS = ['我的秘密', '小明的主页', 'secret-token-123', 'private-feed.example', 'me-avatar.example', '火星城', '加油小明', 'intranet-tok'];
      try {
        await a.front();
        await a.eval(`{ const og = chrome.runtime.getManifest; chrome.runtime.getManifest = () => ({ ...og(), version: '${APPV}' }); }`);
        // 放进一些个人内容
        await J(`page.title = '小明的主页'; page.css = '.x{background:url(https://cdn.example.net/a.png)}';
          let sc; walk(root, n => { if (n.type === 'note') n.text = '我的秘密'; if (n.type === 'shortcuts' && !sc) sc = n; });
          sc.links = [...(sc.links || []), { title: 'Inbox', url: 'https://mail.example/inbox?token=secret-token-123&tab=2' }, { title: 'Wiki', url: 'https://wiki.example/?key=intranet-tok' }];
          const main = findRole('main') || root;
          main.kids.push(mk('weather', { city: '火星城' }), mk('avatar', { avatarType: 'url', avatarUrl: 'https://me-avatar.example/p.png' }), mk('rss', { feeds: 'https://private-feed.example/rss?auth=x' }), mk('text', { text: '加油小明' }));
          save(); flushSave(); render(); await new Promise(r => setTimeout(r, 500)); return 1`);
        // A. 从「更多」打开
        await J(`setEditing(true); tab = 'more'; renderSide(); await new Promise(r => setTimeout(r, 300)); [...document.querySelectorAll('#sideBody button')].find(x => x.textContent === '分享布局…').click(); return 1`);
        await until(card);
        let d = await pv();
        want(d?.title === '分享这个布局' && d.focus && JSON.stringify(d.boxes) === '[false,true]', '对话框：标题、焦点在名称框、默认不保留网站、带 CSS：' + JSON.stringify(d && [d.title, d.focus, d.boxes]));
        want(d && !d.unnamed.length && !d.low.length, '对话框里没有无名控件、对比度够：' + JSON.stringify(d && [d.unnamed, d.low]));
        const goneTxt = (d?.gone || []).join('|');
        for (const re of [/自己写的内容（\d+ 个模块）/, /网站、书签/, /天气的城市/, /头像/, /订阅地址/, /标签页标题/]) want(re.test(goneTxt), '预览里应该列出会去掉：' + re + ' 在 ' + goneTxt);
        want((d?.keep || []).some(x => /模块的设置/.test(x)) && (d?.keep || []).some(x => /自定义 CSS（\d+ 个字）/.test(x)), '预览里应该列出会留下的：' + JSON.stringify(d?.keep));
        // B. 默认导出
        await J(`const c = ${card}; const [n, au] = c.querySelectorAll('.glabel input'); n.value = 'Study desk'; au.value = 'Ada'; return 1`);
        let f = await grab(`[...${card}.querySelectorAll('.row button')].pop().click()`);
        const fj = JSON.stringify(f || {});
        want(f?.kind === 'layout' && f.tpl === 1 && f.v === 4 && f.meta?.name === 'Study desk' && f.meta?.author === 'Ada' && f.meta?.appVersion === APPV && Array.isArray(f.requires?.modules), '分享文件应该是布局模板：' + fj.slice(0, 200));
        for (const t of SECRETS) want(!fj.includes(t), '分享文件里不该有：' + t);
        want(f?.page?.css?.includes('cdn.example.net') && f.page.title === '新标签页', '默认带 CSS、标题换成默认：' + JSON.stringify(f?.page && [f.page.css, f.page.title]));
        want(!(await a.eval(`!!${card}`)) && await until(`/已导出分享用的布局/.test(document.querySelector('.toast')?.textContent || '')`), '下载后对话框关掉、有提示');
        // C. 保留网站：带上网站，去掉密钥参数；不带 CSS
        await J(`shareDlg(); await new Promise(r => setTimeout(r, 200)); ${card}.querySelectorAll('.gopt input')[0].click(); await new Promise(r => setTimeout(r, 100)); return 1`);
        d = await pv();
        want(d.keep.some(x => /网站和书签链接/.test(x)) && !d.gone.some(x => /自定义 CSS/.test(x)), '只勾「保留网站」后预览就要变：' + JSON.stringify(d));
        await J(`${card}.querySelectorAll('.gopt input')[1].click(); await new Promise(r => setTimeout(r, 100)); return 1`);
        d = await pv();
        want(d.keep.some(x => /网站和书签链接/.test(x)) && d.gone.some(x => /像密钥的参数（2 个）/.test(x)) && d.gone.some(x => /自定义 CSS/.test(x)) && !d.gone.some(x => /网站、书签/.test(x)), '勾选后预览要跟着变：' + JSON.stringify(d));
        f = await grab(`[...${card}.querySelectorAll('.row button')].pop().click()`);
        const fj2 = JSON.stringify(f || {});
        want(fj2.includes('mail.example/inbox?tab=2') && fj2.includes('wiki.example') && !fj2.includes('secret-token-123') && !fj2.includes('intranet-tok') && f.page.css === '', '保留网站时去掉密钥参数、不带 CSS：' + fj2.slice(0, 300));
        for (const t of SECRETS.filter(t => !/tok/.test(t))) want(!fj2.includes(t), '保留网站时也不该有：' + t);
        // D. 取消什么都不下载
        const none = await grab(`shareDlg(); [...${card}.querySelectorAll('.row button')].find(x => x.textContent === '取消').click()`);
        want(none === null, '取消不该下载');
        // E. 完整备份照样什么都带
        const full = JSON.stringify(await grab(`exportCfg()`));
        want(full.includes('我的秘密') && full.includes('secret-token-123') && full.includes('小明的主页'), '完整备份应该照样带上个人内容');
        // F. 导入分享的布局：自己的内容不在了；撤销导入能换回
        const shared = JSON.parse(fj);
        await a.eval(`(() => { importCfg(); const fp = document.querySelector('#filePick'), dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(JSON.stringify(shared))}], 's.json')); fp.files = dt.files; fp.onchange(); return 1; })()`);
        await sleep2(500);
        if (await a.eval(`!!${card}`)) await a.eval(`[...${card}.querySelectorAll('.row button')].find(x => x.textContent === '导入').click()`);
        want(await until(`/已导入/.test(document.querySelector('.toast')?.textContent || '')`), '分享的布局应该能导入');
        const imp = await J(`let s = 0, notes = 0; walk(root, n => { if (n.type === 'note') { notes++; if (n.text === '我的秘密') s++; } }); return { s, notes, title: page.title }`);
        want(imp.s === 0 && imp.notes > 0 && imp.title === '新标签页', '导入分享的布局后自己的便签内容不在、结构在：' + JSON.stringify(imp));
        await a.eval(`undoImport()`); await sleep2(500);
        want(await a.eval(`(() => { let s = 0; walk(root, n => { if (n.text === '我的秘密') s++; }); return s > 0 && page.title === '小明的主页'; })()`), '撤销导入应该换回自己的内容');
        // G. 命令面板
        const pal = await J(`openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = '分享'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 300)); const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); closePalette(); return rows`);
        want(pal.some(r => r.includes('分享布局')), '命令面板里应该有「分享布局」：' + JSON.stringify(pal));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'templates',
    desc: '模板文件格式（HB-034）：导出的组件和主题带上 tpl、名字、版本、用到的模块和需要的权限；导入自己导出的、旧格式的模块直接加；有不认识的模块、要求更新的版本、要权限、要读网站时先列出来（对话框有名字、焦点在「导入」），取消什么都不变、导入后去掉不认识的并提示；更新版本的、主题文件放错地方、组件放进导入配置都说清楚；布局模板导入配置前列出不认识的模块和 CSS 加载的网站，取消不变、确认后换上；主题导入认得组件文件和更新版本的主题',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (js) => JSON.parse(await a.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await a.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')`;
      const clearT = () => a.eval(`document.querySelectorAll('.toast').forEach(t => t.remove())`);
      const grab = (call) => J(`let blob = null; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); }; try { ${call}; } finally { URL.createObjectURL = oc; } return JSON.parse(await blob.text())`);
      // 和用户在文件选择框里选了文件一样
      const feed = (fn, obj) => a.eval(`(() => { ${fn}(); const fp = document.querySelector('#filePick'), dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(JSON.stringify(obj))}], 'x.json', { type: 'application/json' })); fp.files = dt.files; fp.onchange(); return 1; })()`);
      const count = (type) => a.eval(`(() => { let c = 0; walk(root, n => { if (n.type === ${JSON.stringify(type)}) c++; }); return c; })()`);
      const dlg = () => J(`const c = document.querySelector('.overlay:not([inert]) .gcard'); if (!c) return null; return { title: c.querySelector('h3').textContent, who: c.querySelector('.ghint')?.textContent || '', items: [...c.querySelectorAll('.tpl-notes:not(.imp-changes) li')].map(x => x.textContent), changes: [...c.querySelectorAll('.imp-changes li')].map(x => x.textContent), focus: document.activeElement?.textContent, role: c.closest('[role=dialog]') ? 1 : c.getAttribute('role'), unnamed: __hbA11y.unnamed(c), low: __hbA11y.lowContrast(c) }`);
      const press = (label) => a.eval(`[...document.querySelector('.overlay:not([inert]) .gcard').querySelectorAll('.row button')].find(x => x.textContent === ${JSON.stringify(label)}).click()`);
      try {
        await a.front();
        // 测试服务器的版本号不是数字（vtest），换成一个真实的样子
        await a.eval(`{ const og = chrome.runtime.getManifest; chrome.runtime.getManifest = () => ({ ...og(), version: '${APPV}' }); }`);
        // A. 导出组件
        const comp = await grab(`let n; walk(root, x => { if (!n && x.type === 'clock') n = x; }); exportNode(n)`);
        want(comp.app === 'Homebase' && comp.kind === 'component' && comp.tpl === 1 && comp.v === 4 && comp.node?.type === 'clock' && comp.meta?.name && /^\d+\.\d+\.\d+$/.test(comp.meta.appVersion) && comp.requires?.app === comp.meta.appVersion && JSON.stringify(comp.requires.modules) === '["clock"]', '导出的组件文件不对：' + JSON.stringify(comp).slice(0, 300));
        const big = await grab(`exportNode(root)`);
        want(big.requires.modules.includes('search') && big.requires.modules.includes('box') && Array.isArray(big.requires.permissions), '导出整页应该列出用到的模块：' + JSON.stringify(big.requires));
        // B. 导出主题：旧版本也读得懂（顶层 kind / v / tokens / name）
        const th = await grab(`downloadTheme({ ...HBTheme.toFile(page), name: 'My Night' })`);
        want(th.kind === 'theme' && th.v === 1 && th.tpl === 1 && th.name === 'My Night' && th.meta?.name === 'My Night' && th.tokens && HBTheme_ok(th), '导出的主题文件不对：' + JSON.stringify(th).slice(0, 300));
        function HBTheme_ok(x) { return typeof x.tokens === 'object' && !Array.isArray(x.tokens); }
        want((await J(`return HBTheme.validate(${JSON.stringify(th)}, themeCtx()).ok`)) === true, '导出的主题应该能被主题校验接受（旧版本的读法）');
        // C. 导入自己导出的组件：直接加，没有对话框
        let c0 = await count('clock');
        await feed('importNode', comp); await until(`${c0} < (() => { let c = 0; walk(root, n => { if (n.type === 'clock') c++; }); return c; })()`);
        want(await count('clock') === c0 + 1 && !(await dlg()), '导入自己导出的组件应该直接加上');
        // D. 旧格式的模块文件、直接是节点的文件
        let n0 = await count('note');
        await feed('importNode', { app: 'Homebase', kind: 'module', v: 4, node: { type: 'note', text: '旧格式' } }); await sleep2(500);
        await feed('importNode', { type: 'note', text: '更旧' }); await sleep2(500);
        want(await count('note') === n0 + 2 && !(await dlg()), '旧格式的模块文件应该照样导入：' + (await count('note')) + ' vs ' + n0);
        // E. 不认识的模块、要求新版本、要权限和网站：先列出来
        const odd = { app: 'Homebase', kind: 'component', tpl: 1, v: 4, meta: { name: '花哨的卡片', author: 'Ada', license: 'CC0' }, requires: { app: '9.9.0' },
          node: { type: 'box', kids: [{ type: 'hologram' }, { type: 'note', text: '留下' }, { type: 'box', kids: [{ type: 'hologram' }, { type: 'pet' }] }, { type: 'search', history: true }, { type: 'rss', feeds: 'https://feeds.example.org/rss' }] } };
        n0 = await count('note');
        await feed('importNode', odd); await until(`document.querySelector('.overlay:not([inert]) .gcard')`);
        let d = await dlg();
        want(d?.title === '导入模块' && /花哨的卡片/.test(d.who) && /Ada/.test(d.who) && /CC0/.test(d.who), '对话框应该写出名字、作者、许可：' + JSON.stringify(d));
        want(d && d.items.length === 4 && /2 种模块.*hologram ×2、pet/.test(d.items[0]) && /9\.9\.0/.test(d.items[1]) && /浏览记录/.test(d.items[2]) && /feeds\.example\.org/.test(d.items[3]), '对话框里要列出不认识的模块、版本、权限、网站：' + JSON.stringify(d?.items));
        want(d && d.focus === '导入' && !d.unnamed.length && !d.low.length, '焦点应该在「导入」，没有无名控件：' + JSON.stringify(d && [d.focus, d.unnamed, d.low]));
        await press('取消'); await sleep2(400);
        want(await count('note') === n0 && !(await dlg()), '取消后什么都不该加');
        await clearT();
        await feed('importNode', odd); await until(`document.querySelector('.overlay:not([inert]) .gcard')`);
        await press('导入'); await until(`/去掉了/.test(${toasts})`);
        const after = await J(`let h = 0, n = 0; walk(root, x => { if (x.type === 'hologram' || x.type === 'pet') h++; if (x.type === 'note' && x.text === '留下') n++; }); return { h, n, t: ${toasts}, perm: chrome.history ? 1 : 0 }`);
        want(after.h === 0 && after.n === 1 && /去掉了 3 个/.test(after.t), '导入后去掉不认识的模块、留下其他的并提示：' + JSON.stringify(after));
        want(!(await a.eval(`window.__hbMock.granted.includes('perm:history') || 0`)), '导入不应该自己去申请权限');
        // F. 不能导入的
        // 提示条一次只显示一条：每个文件分别等它的提示
        const says = async (fn, obj, re) => { await clearT(); await feed(fn, obj); return await until(`${re}.test(${toasts})`) || (await a.eval(toasts)) + ' ≠ ' + re; };
        c0 = await count('clock');
        for (const [obj, re] of [[{ ...comp, tpl: 2 }, '/更新版本/'], [th, '/这是主题文件/'], [{ kind: 'component', tpl: 1, v: 4, node: { type: 'hologram' } }, '/不认识文件里的模块：hologram/']]) {
          const ok = await says('importNode', obj, re); want(ok === true, '从文件导入模块要说清楚原因：' + ok);
        }
        want(await count('clock') === c0, '不能导入的文件不该加任何东西');
        // G. 导入配置：布局模板先列出不认识的模块和 CSS 加载的网站
        await clearT();
        const before = await a.eval(`JSON.stringify(root).length`);
        const lay = { app: 'Homebase', kind: 'layout', tpl: 1, v: 4, meta: { name: '研究' }, page: { mode: 'dark', css: '.x{background:url(https://cdn.example.net/a.png)}' }, root: { id: 'root', type: 'box', role: 'root', kids: [{ type: 'note', text: '布局模板' }, { type: 'pet' }] } };
        await feed('importCfg', lay); await until(`document.querySelector('.overlay:not([inert]) .gcard')`);
        d = await dlg();
        want(d?.title === '导入配置' && d.items.some(x => /pet/.test(x)) && d.items.some(x => /cdn\.example\.net/.test(x)), '导入布局模板前应该列出不认识的模块和 CSS 加载的网站：' + JSON.stringify(d));
        await press('取消'); await sleep2(400);
        want(await a.eval(`JSON.stringify(root).length`) === before, '取消后布局不该变');
        await feed('importCfg', lay); await until(`document.querySelector('.overlay:not([inert]) .gcard')`); await press('导入');
        want(await until(`(() => { let ok = false; walk(root, n => { if (n.text === '布局模板') ok = true; }); return ok; })() && /已导入/.test(${toasts})`), '确认后应该换成布局模板');
        await a.eval(`undoImport()`); await sleep2(500);
        // 自己的完整备份：有新闻源、要权限也不问（恢复自己的数据）；有不认识的模块才问
        await clearT();
        const own = await grab(`exportCfg()`);
        own.root.kids.push({ type: 'rss', feeds: 'https://own.example/rss' }, { type: 'search', history: true });
        await feed('importCfg', own); await until(`document.querySelector('.overlay:not([inert]) .gcard')`);
        d = await dlg();
        // 导入前都会先显示改动（HB-036），但自己的备份不因为权限或网站多说
        want(d && d.items.length === 0 && d.changes.some(x => /新增.*新闻/.test(x)), '导入自己的备份只显示改动，不因为权限或网站多说：' + JSON.stringify(d));
        await press('导入');
        want(await until(`/已导入/.test(${toasts})`), '导入自己的备份应该成功');
        await a.eval(`undoImport()`); await sleep2(500); await clearT();
        own.root.kids.push({ type: 'pet' });
        await feed('importCfg', own); await until(`document.querySelector('.overlay:not([inert]) .gcard')`);
        d = await dlg();
        want(d && d.items.length === 1 && /pet/.test(d.items[0]), '备份里有不认识的模块时要先说（只说这一条）：' + JSON.stringify(d?.items));
        await press('取消'); await sleep2(300);
        // H. 导入配置：组件、主题放错地方；更新版本的布局模板
        for (const [obj, re] of [[comp, '/单个模块的文件/'], [th, '/这是主题文件/'], [{ ...lay, tpl: 2 }, '/更新版本/']]) {
          const ok = await says('importCfg', obj, re); want(ok === true, '导入配置要认出组件、主题和更新版本：' + ok);
        }
        // I. 主题导入：组件文件、更新版本的主题
        await J(`setEditing(true); tab = 'theme'; renderSide(); await new Promise(r => setTimeout(r, 300)); return 1`);
        for (const [obj, re] of [[comp, '/单个模块的文件/'], [{ ...th, tpl: 2 }, '/更新版本/']]) {
          const ok = await says('importTheme', obj, re); want(ok === true, '主题导入要认出组件和更新版本：' + ok);
        }
        await feed('importTheme', th); await until(`document.querySelector('#themePv')`);
        const pv = await J(`const r = document.querySelector('#themePv b')?.textContent; endThemePreview(); setEditing(false); return r`);
        want(pv === 'My Night', '导出的主题应该能导入预览：' + pv);
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'shelf',
    desc: '继续工作（HB-033）：加模块、空的说明、没有无名控件；「保存这个窗口」拒绝权限时只提示；允许后列出这个窗口的网页（跳过新标签页自己、设置页、重复的），可以勾掉、起名字，保存不打开也不关闭标签页；打开会话先确认、超过 20 个先只勾 20 个、多勾不能打开；改名、删除撤销；会话属于空间（另一个空间看不到，「所有空间」能看到）；稍后读：粘贴网址（补 https、焦点留着）、重复提示、固定、已读、隐藏已读、备注、删除撤销；命令面板；工具栏弹窗加入和移除、主页马上更新；备份导出带上、导入换掉、撤销导入换回；刷新还在',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const J = async (p, js) => JSON.parse(await p.eval(`(async () => JSON.stringify(await (async () => { ${js} })()))()`));
      const until = async (p, js, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await p.eval(`!!(${js})`)) return true; await sleep2(100); } return false; };
      const toasts = `[...document.querySelectorAll('.toast')].map(t => t.textContent).join('|')`;
      const clearT = () => a.eval(`document.querySelectorAll('.toast').forEach(t => t.remove())`);
      const stored = () => J(a, `return __hbMock.local.shelf || null`);
      const dlg = () => J(a, `const c = document.querySelector('.overlay:not([inert]) .gcard'); if (!c) return null; return { title: c.querySelector('h3').textContent, rows: [...c.querySelectorAll('.glist li')].map(li => (li.querySelector('input').checked ? '+' : '-') + li.querySelector('.gt').textContent),
        hint: [...c.querySelectorAll('.ghint')].map(x => x.textContent).join('|'), go: [...c.querySelectorAll('.row button')].pop().textContent, goOff: [...c.querySelectorAll('.row button')].pop().disabled }`);
      // 主页重画（比如启动后的同步）时模块会短暂不在：等它在了再点
      const tap = async (sel) => { await until(a, `document.querySelector(${JSON.stringify(sel)})`); await a.eval(`document.querySelector(${JSON.stringify(sel)}).click()`); };
      const goBtn = `[...document.querySelector('.overlay:not([inert]) .gcard').querySelectorAll('.row button')].pop()`;
      try {
        await a.front();
        // A. 加模块
        await J(a, `setEditing(true); await new Promise(r => setTimeout(r, 300)); addNode('shelf'); await new Promise(r => setTimeout(r, 300)); setEditing(false); return 1`);
        await until(a, `document.querySelector('.shelf .sh-btn') && !document.body.classList.contains('editing')`); await sleep2(300);
        const add = await J(a, `const m = document.querySelector('.shelf'); return { ok: !!m, text: m?.textContent || '', unnamed: __hbA11y.unnamed(m), low: __hbA11y.lowContrast(m) }`);
        want(add.ok && /还没有保存的会话/.test(add.text) && /稍后读是空的/.test(add.text), '加了模块应该显示两部分和空的说明：' + JSON.stringify(add).slice(0, 300));
        want(!add.unnamed?.length && !add.low?.length, '模块里有没名字的控件或对比度不够：' + JSON.stringify([add.unnamed, add.low]));
        // B. 拒绝权限：只提示，不弹对话框
        await a.eval(`window.__HB_TABS = [{ id: 1, url: location.href, title: 'Homebase' }, { id: 2, url: 'https://github.com/', title: 'GitHub', active: true }, { id: 3, url: 'chrome://settings/', title: '设置' }, { id: 4, url: 'https://github.com/#readme', title: 'GitHub 2' }, { id: 5, url: 'https://docs.example.org/a', title: 'Docs' }]`);
        const deny = await J(a, `const o = chrome.permissions.request; chrome.permissions.request = () => Promise.resolve(false); while (!document.querySelector('.shelf .sh-btn')) await new Promise(r => setTimeout(r, 50)); document.querySelector('.shelf .sh-btn').click(); await new Promise(r => setTimeout(r, 400)); chrome.permissions.request = o;
          return { dlg: !!document.querySelector('.overlay:not([inert]) .gcard'), toasts: ${toasts}, perm: tabsPerm }`);
        want(!deny.dlg && /没有获得读取标签页的权限/.test(deny.toasts) && !deny.perm, '拒绝权限时应该只提示：' + JSON.stringify(deny));
        await clearT();
        // C. 允许：列出网页，可以勾掉、起名字
        await a.eval(`window.__hbOpened = []`); await tap('.shelf .sh-btn');
        await until(a, `document.querySelector('.overlay:not([inert]) .gcard')`);
        let d = await dlg();
        want(d?.title === '保存这个窗口的网页' && JSON.stringify(d.rows) === '["+GitHub","+Docs"]' && /1 个不是网页/.test(d.hint) && /不会关闭这些标签页/.test(d.hint) && d.go === '保存 2 个', '保存窗口的对话框不对：' + JSON.stringify(d));
        await a.eval(`document.querySelectorAll('.overlay:not([inert]) .gcard .glist input')[1].click()`); d = await dlg();
        want(d.go === '保存 1 个', '勾掉一个后应该是「保存 1 个」：' + d.go);
        await a.eval(`{ document.querySelectorAll('.overlay:not([inert]) .gcard .glist input')[1].click(); const n = document.querySelector('.overlay:not([inert]) .gcard .glabel input'); n.value = '写代码'; n.focus(); }`);
        await a.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await until(a, `__hbMock.local.shelf?.sessions?.length`);
        await until(a, `document.querySelector('.shelf .sh-row .sh-t')`);
        let sh = await stored();
        want(sh?.sessions?.[0]?.name === '写代码' && sh.sessions[0].space === 'default' && JSON.stringify(sh.sessions[0].links.map(l => l.url)) === '["https://github.com/","https://docs.example.org/a"]', '存下的会话不对：' + JSON.stringify(sh));
        const after = await J(a, `return { opened: window.__hbOpened.length, dlg: !!document.querySelector('.overlay:not([inert]) .gcard'), toasts: ${toasts}, perm: tabsPerm, row: document.querySelector('.shelf .sh-row .sh-t')?.textContent }`);
        want(!after.opened && !after.dlg && /已保存会话「写代码」（2 个网页）/.test(after.toasts) && after.perm && after.row === '写代码', '保存后：' + JSON.stringify(after));
        await clearT();
        // D. 打开会话：先确认
        await tap('.shelf .sh-main'); await until(a, `document.querySelector('.overlay:not([inert]) .gcard')`);
        d = await dlg(); want(d?.title === '打开「写代码」' && d.go === '打开 2 个', '打开会话应该先确认：' + JSON.stringify(d));
        await a.eval(`${goBtn}.click()`); await until(a, `window.__hbOpened.length === 2`);
        want(JSON.stringify(await J(a, `return window.__hbOpened`)) === '["https://github.com/","https://docs.example.org/a"]', '应该打开会话里的两个网页');
        // E. 超过 20 个
        await J(a, `await putShelf(s => HBShelf.addSession(s, { name: '很多', space: 'default', links: Array.from({ length: 25 }, (_, i) => ({ title: 'p' + i, url: 'https://p' + i + '.example/' })) })); return 1`);
        await until(a, `[...document.querySelectorAll('.shelf .sh-t')].some(x => x.textContent === '很多')`);
        await a.eval(`[...document.querySelectorAll('.shelf .sh-main')].find(x => x.textContent.includes('很多')).click()`); await until(a, `document.querySelector('.overlay:not([inert]) .gcard')`);
        d = await dlg();
        want(d.rows.filter(r => r[0] === '+').length === 20 && d.go === '打开 20 个' && /一次最多打开 20 个/.test(d.hint), '超过 20 个应该先只勾 20 个：' + JSON.stringify({ n: d.rows.filter(r => r[0] === '+').length, go: d.go, hint: d.hint }));
        await a.eval(`document.querySelectorAll('.overlay:not([inert]) .gcard .glist input')[22].click()`); d = await dlg();
        want(d.goOff && d.go === '一次最多打开 20 个', '勾了 21 个时不能打开：' + JSON.stringify({ go: d.go, off: d.goOff }));
        await a.eval(`closeGroupDlg()`); await sleep2(250);
        // F. 改名、删除撤销
        await a.eval(`[...document.querySelectorAll('.shelf .sh-row')].find(r => r.textContent.includes('很多')).querySelector('.mini').click()`); await until(a, `document.querySelector('.overlay:not([inert]) .gcard input')`);
        await a.eval(`{ const i = document.querySelector('.overlay:not([inert]) .gcard .glabel input'); i.value = '读论文'; ${goBtn}.click(); }`);
        want(await until(a, `__hbMock.local.shelf.sessions.some(s => s.name === '读论文')`), '改名没存下');
        await clearT(); await until(a, `[...document.querySelectorAll('.shelf .sh-row')].some(r => r.textContent.includes('读论文'))`);
        await a.eval(`[...document.querySelectorAll('.shelf .sh-row')].find(r => r.textContent.includes('读论文')).querySelectorAll('.mini')[1].click()`);
        await until(a, `__hbMock.local.shelf.sessions.length === 1`);
        await a.eval(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click()`);
        want(await until(a, `__hbMock.local.shelf.sessions.length === 2`), '删除会话应该能撤销');
        // G. 会话属于空间
        const sp = await J(a, `await createSpace(true); spaceNaming = null; setEditing(false); await new Promise(r => setTimeout(r, 400)); const here = document.querySelectorAll('.shelf .sh-row').length;
          saveWindowSession(); while (!document.querySelector('.overlay:not([inert]) .gcard')) await new Promise(r => setTimeout(r, 50));
          [...document.querySelector('.overlay:not([inert]) .gcard').querySelectorAll('.row button')].pop().click();
          while (__hbMock.local.shelf.sessions.length < 3) await new Promise(r => setTimeout(r, 50));
          const newSp = shown, savedIn = __hbMock.local.shelf.sessions[0].space, own = HBShelf.sessionsFor(shelf, shown).length;
          await putShelf(s => HBShelf.remove(s, 'session', s.sessions[0].id)); await new Promise(r => setTimeout(r, 300));
          let m; walk(root, n => { if (n.type === 'shelf') m = n; }); m.allSpaces = true; save(); render(); await new Promise(r => setTimeout(r, 400));
          const all = [...document.querySelectorAll('.shelf .sh-row small')].map(x => x.textContent); await goSpace('default', { quiet: true }); await new Promise(r => setTimeout(r, 300)); return { here, all, newSp, savedIn, own }`);
        want(sp.savedIn === sp.newSp && sp.newSp !== 'default' && sp.own === 1, '在新空间保存的会话应该属于新空间：' + JSON.stringify(sp));
        want(sp.here === 0 && sp.all.length === 2 && sp.all.every(t => /默认空间/.test(t)), '会话应该属于保存时的空间：' + JSON.stringify(sp));
        // H. 稍后读
        await a.eval(`{ const i = document.querySelector('.shelf .sh-add'); i.focus(); i.value = 'news.example.com/a'; }`);
        await a.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        await until(a, `__hbMock.local.shelf.later.length === 1`); await sleep2(300);
        let L = await J(a, `return { item: __hbMock.local.shelf.later[0], focus: document.activeElement?.className, val: document.activeElement?.value }`);
        want(L.item.url === 'https://news.example.com/a' && L.focus === 'sh-add' && L.val === '', '粘贴网址加入稍后读（补 https、焦点留在输入框）：' + JSON.stringify(L));
        await J(a, `for (const u of ['https://b.example/', 'https://c.example/']) await putShelf(s => HBShelf.addLater(s, { url: u, title: u.slice(8, 9).toUpperCase() })); return 1`);
        await a.eval(`{ const i = document.querySelector('.shelf .sh-add'); i.focus(); i.value = 'https://news.example.com/a#x'; }`);
        await a.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
        want(await until(a, `/已经在稍后读里了/.test(${toasts})`), '重复加入应该提示');
        const rowBtn = (title, i) => `[...document.querySelectorAll('.shelf .sh-row.later')].find(r => r.querySelector('.sh-t').textContent === ${JSON.stringify(title)}).querySelectorAll('.mini')[${i}]`;
        await a.eval(`${rowBtn('news.example.com', 0)}.click()`); await until(a, `__hbMock.local.shelf.later.some(x => x.pinned)`); await sleep2(250);
        await a.eval(`${rowBtn('C', 1)}.click()`); await until(a, `__hbMock.local.shelf.later.some(x => x.done)`); await sleep2(250);
        L = await J(a, `return [...document.querySelectorAll('.shelf .sh-row.later')].map(r => (r.classList.contains('pinned') ? '^' : '') + (r.classList.contains('done') ? 'x' : '') + r.querySelector('.sh-t').textContent + ':' + r.querySelectorAll('.mini')[0].getAttribute('aria-pressed') + r.querySelectorAll('.mini')[1].getAttribute('aria-pressed'))`);
        want(JSON.stringify(L) === '["^news.example.com:truefalse","B:falsefalse","xC:falsetrue"]', '固定的在前、已读的在后，aria-pressed 跟着变：' + JSON.stringify(L));
        await a.eval(`${rowBtn('B', 2)}.click()`); await until(a, `document.querySelector('.overlay:not([inert]) .gcard textarea')`);
        const wrap = await J(a, `const c = document.querySelector('.overlay:not([inert]) .gcard'), bs = c.querySelectorAll('.row button'); bs[bs.length - 1].focus();
          c.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })); return document.activeElement.tagName`);
        want(wrap === 'TEXTAREA', '备注对话框里 Tab 应该从最后一个按钮回到备注框：' + wrap);
        await a.eval(`document.querySelector('.overlay:not([inert]) .gcard textarea').value = '周末看'; ${goBtn}.click()`);
        want(await until(a, `[...document.querySelectorAll('.shelf .sh-row.later small')].some(x => /周末看/.test(x.textContent))`), '备注应该显示出来');
        L = await J(a, `let m; walk(root, n => { if (n.type === 'shelf') m = n; }); m.hideDone = true; save(); render(); await new Promise(r => setTimeout(r, 300)); const t = [...document.querySelectorAll('.shelf .sh-row.later .sh-t')].map(x => x.textContent); m.hideDone = false; save(); render(); await new Promise(r => setTimeout(r, 300)); return t`);
        want(JSON.stringify(L) === '["news.example.com","B"]', '隐藏已读：' + JSON.stringify(L));
        await clearT();
        await a.eval(`${rowBtn('B', 3)}.click()`); await until(a, `__hbMock.local.shelf.later.length === 2`);
        await a.eval(`[...document.querySelectorAll('.toast button')].find(x => x.textContent === '撤销').click()`);
        want(await until(a, `__hbMock.local.shelf.later.length === 3 && __hbMock.local.shelf.later.some(x => x.note === '周末看')`), '删除稍后读应该能撤销（备注还在）');
        // 别的标签页刚写入、这个页面还没收到通知：改动前先重新读存储，不会盖掉它
        const race = await J(a, `const cur = JSON.parse(JSON.stringify(__hbMock.local.shelf)); cur.later.push({ id: 'lzz', url: 'https://other-tab.example/', title: 'Other', at: 1, pinned: false, done: false, note: '' });
          const raw = JSON.parse(localStorage.getItem('__hbMock')); raw.local.shelf = cur; localStorage.setItem('__hbMock', JSON.stringify(raw)); await putShelf(s => HBShelf.updateLater(s, s.later.find(x => x.title === 'B').id, { pinned: true })); await new Promise(r => setTimeout(r, 300));
          const urls = __hbMock.local.shelf.later.map(x => x.url); await putShelf(s => HBShelf.remove(s, 'later', 'lzz')); await putShelf(s => HBShelf.updateLater(s, s.later.find(x => x.title === 'B').id, { pinned: false })); return urls`);
        want(race.includes('https://other-tab.example/'), '改动前没有重新读存储，盖掉了别的标签页刚加的：' + JSON.stringify(race));
        // I. 命令面板
        const pal = await J(a, `openPalette(); await new Promise(r => setTimeout(r, 200)); const i = document.querySelector('.pal-in'); i.value = '会话'; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 400));
          const rows = [...document.querySelectorAll('.pal .sg')].map(x => x.textContent); closePalette(); return rows`);
        want(pal.some(r => r.includes('把这个窗口存成会话')) && pal.some(r => r.includes('打开会话「写代码」')), '命令面板里应该有会话命令：' + JSON.stringify(pal));
        // J. 工具栏弹窗
        const p = await b.newPage({ context: a.ctx });
        await p.addInit(`window.__HB_TAB = { url: 'https://blog.example/post', title: 'A post – Blog' }; window.close = () => {};`);
        await p.goto(`${origin}/ext/popup.html`); await until(p, `document.body.dataset.ready`, 8000);
        const p1 = await J(p, `return document.querySelector('#later span').textContent`);
        await p.eval(`document.querySelector('#later').click()`); want(await until(p, `/已在稍后读/.test(document.querySelector('#later span').textContent) && document.querySelector('#later').classList.contains('added')`), '弹窗加入后按钮应该变成「已在稍后读 · 点击移除」');
        const p2 = await J(p, `return { btn: document.querySelector('#later span').textContent, note: document.querySelector('#note').textContent }`);
        want(p1 === '稍后读' && /已加入稍后读/.test(p2.note), '弹窗加入稍后读：' + JSON.stringify([p1, p2]));
        await a.front();
        want(await until(a, `[...document.querySelectorAll('.shelf .sh-row.later .sh-t')].some(x => x.textContent === 'Blog')`), '主页应该马上显示弹窗加的稍后读');
        await p.eval(`document.querySelector('#later').click()`); want(await until(p, `document.querySelector('#later span').textContent === '稍后读' && !document.querySelector('#later').classList.contains('added')`), '弹窗移除后按钮应该变回「稍后读」');
        want(await until(a, `!__hbMock.local.shelf.later.some(x => x.url === 'https://blog.example/post')`), '弹窗里再点一下应该移除');
        await p.close();
        // K. 备份：导出带上，导入换掉，撤销导入换回
        const bk = await J(a, `let blob = null; const oc = URL.createObjectURL; URL.createObjectURL = (x) => { blob = x; return oc.call(URL, x); }; try { exportCfg(); } finally { URL.createObjectURL = oc; }
          const d = JSON.parse(await blob.text()); const n = d.shelf?.sessions?.length;
          d.shelf = { v: 1, sessions: [{ id: 'imp', name: '导入的', space: 'default', at: 1, links: [{ title: 'X', url: 'https://x.example/' }, { url: 'javascript:alert(1)' }] }], later: [] };
          await importData(d); await new Promise(r => setTimeout(r, 400)); const imp = { names: shelf.sessions.map(s => s.name), links: shelf.sessions[0]?.links.length, stored: __hbMock.local.shelf.sessions.length, t: ${toasts} };
          await undoImport(); await new Promise(r => setTimeout(r, 400)); return { n, imp, back: shelf.sessions.map(s => s.name).sort(), later: shelf.later.length }`);
        want(bk.n === 2 && JSON.stringify(bk.imp.names) === '["导入的"]' && bk.imp.links === 1 && /有 1 处数据读不懂/.test(bk.imp.t), '导入备份里的会话（坏网址去掉）：' + JSON.stringify(bk));
        want(JSON.stringify(bk.back) === '["写代码","读论文"]' && bk.later === 3, '撤销导入应该换回原来的会话和稍后读：' + JSON.stringify(bk));
        // L. 刷新还在
        await a.eval(`flushSave(); location.reload()`).catch(() => {}); await sleep2(800); await until(a, `typeof __hbWaitReady === 'function'`, 15000); await a.eval(`__hbWaitReady(15000)`); await sleep2(300);
        const rl = await J(a, `return { s: document.querySelectorAll('.shelf .sh-row:not(.later)').length, l: document.querySelectorAll('.shelf .sh-row.later').length, perm: tabsPerm }`);
        want(rl.s === 2 && rl.l === 3 && rl.perm, '刷新后还在、记得已经允许过：' + JSON.stringify(rl));
        want(!(await a.eval(`window.__hbErrors?.length || 0`)), '页面报错');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'popup-target',
    desc: '工具栏弹窗加到指定空间和模块（HB-029）：已加过的说出在哪里；加到另一个空间时开着的主页不会盖掉它，换过去能看到；记住上一次的目标；改名、移除；当前空间加了主页马上显示；没有可加的模块时说明怎么办',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const popup = async (tab, ctx = a.ctx) => {
        const p = await b.newPage({ context: ctx });
        await p.addInit(`window.__HB_TAB = ${JSON.stringify(tab)}; window.close = () => { window.__closed = true; };`);
        await p.goto(`${origin}/ext/popup.html`);
        await p.eval(`new Promise((ok, no) => { const t0 = Date.now(), t = setInterval(() => { if (document.body.dataset.ready) { clearInterval(t); ok(1); } else if (Date.now() - t0 > 8000) { clearInterval(t); no(new Error('弹窗 8 秒内没准备好')); } }, 20); })`);
        return p;
      };
      const PS = (p) => p.eval(`JSON.stringify({ btn: document.querySelector('#add span').textContent, dis: document.querySelector('#add').disabled, note: document.querySelector('#note').hidden ? '' : document.querySelector('#note').textContent,
        row: !document.querySelector('#whereRow').hidden, groups: [...document.querySelectorAll('#where option')].map(o => o.textContent.split(' › ')[0]), opts: [...document.querySelectorAll('#where option')].map(o => (o.selected ? '*' : '') + o.textContent.replace(' › ', '/')) })`).then(JSON.parse);
      const pick = (p, group) => p.eval(`(() => { const o = [...document.querySelectorAll('#where option')].find(o => o.textContent.split(' › ')[0] === ${JSON.stringify(group)}); const s = document.querySelector('#where'); s.value = o.value; s.dispatchEvent(new Event('change')); return 1; })()`);
      // 点了以后等按钮变了（写入完成）再往下，最多 3 秒：负载高时写入可能超过几百毫秒
      const click = async (p) => { const t0 = await p.eval(`document.querySelector('#add span').textContent`); await p.eval(`document.querySelector('#add').click(); 1`);
        for (let i = 0; i < 30; i++) { await sleep2(100); if (await p.eval(`document.querySelector('#add span').textContent`) !== t0) break; } await sleep2(100); };
      const store = (p) => p.eval(`chrome.storage.local.get(['layout', 'spaces', 'popupTarget'])`);
      const linksIn = (L) => { const out = []; (function w(n) { if (!n) return; if (n.type === 'shortcuts' && (n.source || 'list') === 'list') out.push(...(n.links || []).map(l => l.title + '|' + l.url)); (n.kids || []).forEach(w); })(L?.root); return out; };
      try {
        // 准备：第一个网站图标模块的来源改成「快捷方式」，放一个 GitHub；复制成第二个空间「工作」，回到默认空间
        const copyId = await a.eval(`(async () => { let f; walk(root, n => { if (n.type === 'shortcuts' && !f) f = n; });
          f.source = 'list'; f.title = ''; f.links = [{ title: 'GH', url: 'https://github.com/' }]; save(); flushSave();
          await createSpace(true); const id = shown; spaces.list.find(e => e.id === id).name = '工作'; await chrome.storage.local.set({ spaces });
          setEditing(false); await goSpace('default', { quiet: true }); await new Promise(r => setTimeout(r, 300)); return id; })()`);
        want(typeof copyId === 'string' && copyId !== 'default', '准备第二个空间失败：' + copyId);

        // ① 已经加过的网站：两个空间都有，按钮说已在，提示说另一个空间也有
        let p = await popup({ url: 'https://github.com/#readme', title: 'GitHub' });
        let s = await PS(p);
        want(s.btn === '已在主页 · 点击移除', '已经在当前空间的网站，按钮应该说已在：' + JSON.stringify(s));
        want(/已经加在：工作 › /.test(s.note), '应该说出另一个空间里也有：' + JSON.stringify(s));
        want(s.row && s.groups.length === 2 && s.groups[1] === '工作' && s.opts[0].startsWith('*'), '有两个空间时应该能选，默认选当前空间：' + JSON.stringify(s));
        want(s.opts.every(o => o.includes('/')), '有两个空间时每个选项都要写出空间名：' + JSON.stringify(s.opts));
        await p.close();

        // ② 加到另一个空间：存进 spaces，不碰 layout；开着的主页（在默认空间）收到后不会盖掉
        p = await popup({ url: 'https://news.example.com/today', title: 'Today - Example News' });
        s = await PS(p);
        want(s.btn === '添加到主页' && !s.note, '没加过的网站应该能加：' + JSON.stringify(s));
        await pick(p, '工作'); await click(p);
        s = await PS(p);
        want(s.btn === '已在主页 · 点击移除' && /已添加到「工作 › /.test(s.note), '加到「工作」后应该说加在哪里：' + JSON.stringify(s));
        let st = await store(p);
        want(linksIn(st.spaces?.data?.[copyId]).some(x => x.includes('news.example.com')), '新网站应该存进「工作」空间：' + JSON.stringify(linksIn(st.spaces?.data?.[copyId])));
        want(!linksIn(st.layout).some(x => x.includes('news.example.com')), '不该加到当前空间');
        want(st.popupTarget?.space === copyId, '应该记住这次的目标：' + JSON.stringify(st.popupTarget));
        await sleep2(400);
        // 主页在这之后改一下当前空间、保存（会写 spaces 索引）：不能把弹窗加的东西盖掉
        await a.eval(`page.accent = '#123456'; save(); flushSave(); 1`); await sleep2(400);
        st = await store(p);
        want(linksIn(st.spaces?.data?.[copyId]).some(x => x.includes('news.example.com')), '主页保存后，弹窗加到「工作」的网站不该丢');
        await p.close();

        // ③ 再打开：默认选上次的目标；改名会存下来
        p = await popup({ url: 'https://news.example.com/today', title: 'Today - Example News' });
        s = await PS(p);
        want(s.opts.some(o => o.startsWith('*工作/')) && s.btn === '已在主页 · 点击移除', '再打开应该选上次的「工作」：' + JSON.stringify(s));
        await p.eval(`const t = document.querySelector('#title'); t.value = '新闻'; t.dispatchEvent(new Event('change')); 1`);
        for (let i = 0; i < 30; i++) { await sleep2(100); st = await store(p); if (linksIn(st.spaces?.data?.[copyId]).includes('新闻|https://news.example.com/today')) break; }
        want(linksIn(st.spaces?.data?.[copyId]).includes('新闻|https://news.example.com/today'), '改名应该存进「工作」：' + JSON.stringify(linksIn(st.spaces?.data?.[copyId])));

        // ④ 选当前空间加：开着的主页马上显示；弹窗开着时主页刚存的改动（主题色）不能被弹窗盖掉
        await a.eval(`page.accent = '#654321'; save(); flushSave(); 1`); await sleep2(300);
        await pick(p, s.groups[0]); await click(p);
        st = await store(p);
        want(st.layout?.page?.accent === '#654321', '弹窗加网站时盖掉了主页刚存的改动：' + st.layout?.page?.accent);
        // 主页这时是后台标签页，计时器被限到约 1 秒一次：最多等 3 秒
        let shownNow = false;
        for (let i = 0; i < 30 && !shownNow; i++) { await sleep2(100); shownNow = await a.eval(`[...document.querySelectorAll('a[href]')].some(x => x.href.startsWith('https://news.example.com/today'))`); }
        want(shownNow, '加到当前空间后，开着的主页应该马上显示：' + JSON.stringify({ stored: linksIn((await store(p)).layout), home: await a.eval(`JSON.stringify({ saveT: !!saveT, ext: !!extLocal, editing, savedAt, shown })`) }));
        await p.close();

        // ⑤ 主页换到「工作」：看得到改过名的新网站
        await a.eval(`goSpace(${JSON.stringify(copyId)}, { quiet: true })`); await sleep2(500);
        const inWork = await a.eval(`(() => { const out = []; walk(root, n => { if (n.type === 'shortcuts') out.push(...(n.links || []).map(l => l.title)); }); return out; })()`);
        want(inWork.includes('新闻'), '换到「工作」应该看到弹窗加的网站：' + JSON.stringify(inWork));

        // ⑥ 现在「工作」是当前空间：选它、移除（改的是 layout）
        p = await popup({ url: 'https://news.example.com/today', title: 'x' });
        s = await PS(p);
        want(s.groups[0] === '工作' && s.opts.some(o => o.startsWith('*默认空间/')), '换到「工作」后它排在最前，默认仍选上次用的（④ 加到了默认空间）：' + JSON.stringify(s));
        await pick(p, '工作'); await click(p);
        st = await store(p);
        want(!linksIn(st.layout).some(x => x.includes('news.example.com')) && st.layout?.space === copyId, '移除应该改当前空间（「工作」）的布局：' + JSON.stringify(linksIn(st.layout)));
        want(!(await p.eval(`window.__closed || false`)), '加和移除不该关掉弹窗');
        await p.close();
      } finally { await a.close(); }

      // ⑦ 没有可以加的模块（网站图标来源是书签）：按钮不能点，说明怎么做；只有一个目标时不显示选择
      const { page: c } = await openHomebase(b, origin, { seed: typical() });
      try {
        await c.eval(`walk(root, n => { if (n.type === 'shortcuts') n.source = 'bookmarks'; }); save(); flushSave(); 1`); await sleep2(300);
        const p = await popup({ url: 'https://example.org/', title: 'Example' }, c.ctx);
        const s = await PS(p);
        want(s.dis && /「快捷方式」模块/.test(s.note) && !s.row, '没有可加的模块时应该说明：' + JSON.stringify(s));
        await p.close();
        const p2 = await popup({ url: 'chrome://settings/', title: 'Settings' }, c.ctx);
        want(await p2.eval(`!document.querySelector('#cant').hidden && document.querySelector('#cur').hidden`), 'chrome:// 页面应该说不能添加');
        await p2.close();
      } finally { await c.close(); }
      return fails;
    },
  },
  {
    name: 'palette-cmd',
    desc: '命令面板的命令、模糊搜索和最近使用（HB-028）：搜「深色」出现命令、Enter 换成深色；不在编辑时没有「完成编辑」；模糊搜索 gthb 找到书签 GitHub、gml 找到主页上的 Gmail；打开过的链接出现在「最近使用」、刷新后还在、搜索时排在前面；危险命令（恢复默认）第一次 Enter 只提示确认（读屏文字、页面不变），换一项就取消，再按一次才执行（存了以前的版本、有提示）；清除最近使用也要确认；深色主题下确认中的那一行对比度够；1000 条书签时从输入到书签结果画出来的时间',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: typical() });
      const sleep2 = (ms) => new Promise(r => setTimeout(r, ms));
      const CMD = 4; // 测试页面的平台固定是 Mac
      const key = async (p, k, code, vk, mods = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await p.send('Input.dispatchKeyEvent', { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }); await sleep2(120); };
      const cmdK = (p = a) => key(p, 'k', 'KeyK', 75, CMD);
      const down = () => key(a, 'ArrowDown', 'ArrowDown', 40), enter = () => key(a, 'Enter', 'Enter', 13), esc = () => key(a, 'Escape', 'Escape', 27);
      const typeText = async (t, p = a) => { await p.send('Input.insertText', { text: t }); await sleep2(500); };
      const S = (p = a) => p.eval(`JSON.stringify((() => { const inp = document.querySelector('.pal-in'); const ad = inp?.getAttribute('aria-activedescendant');
        const rows = [...document.querySelectorAll('.pal .sg')];
        return { open: !!inp, heads: [...document.querySelectorAll('.pal .sg-head')].map(h => h.textContent),
          rows: rows.map(r => r.querySelector('.sg-main').textContent + ' | ' + r.querySelector('.sg-sub').textContent),
          groups: (() => { const g = {}; let cur = ''; for (const n of document.querySelectorAll('.pal-list > *')) { if (n.classList.contains('sg-head')) cur = n.textContent; else if (n.classList.contains('sg')) (g[cur] = g[cur] || []).push(n.querySelector('.sg-main').textContent); } return g; })(),
          onIdx: ad ? rows.indexOf(document.getElementById(ad)) : -1, armed: rows.filter(r => r.classList.contains('armed')).length, live: document.querySelector('.pal [role=status]')?.textContent || '' };
      })())`).then(JSON.parse);
      const pick = async (text) => { for (let i = 0; i < 20; i++) { const s = await S(); if (s.rows[s.onIdx]?.startsWith(text)) return true; await down(); } return false; };
      try {
        await a.eval(`window.__opened = []; window.openUrl = (u, w) => __opened.push([u, w]); 1`);
        await sleep2(400);
        // 命令
        await cmdK(); await typeText('深色');
        let s = await S();
        want((s.groups['命令'] || []).includes('配色：深色'), '搜「深色」应该出现命令：' + JSON.stringify(s.groups));
        want(await pick('配色：深色'), '没选到「配色：深色」'); await enter(); await sleep2(200);
        want(await a.eval(`page.mode`) === 'dark' && !(await S()).open, 'Enter 应该换成深色并关闭面板：' + await a.eval(`page.mode`));
        await cmdK(); await typeText('编辑'); s = await S();
        want((s.groups['命令'] || []).includes('编辑主页') && !(s.groups['命令'] || []).includes('完成编辑'), '不在编辑时应该有「编辑主页」、没有「完成编辑」：' + JSON.stringify(s.groups['命令']));
        await esc();
        // 模糊搜索
        await cmdK(); await typeText('gthb'); s = await S();
        want((s.groups['书签'] || [])[0] === 'GitHub', '模糊搜索 gthb 应该找到书签 GitHub：' + JSON.stringify(s.groups));
        await esc();
        await cmdK(); await typeText('gml'); s = await S();
        want((s.groups['主页上的链接'] || [])[0] === 'Gmail', '模糊搜索 gml 应该找到主页上的 Gmail：' + JSON.stringify(s.groups));
        await esc();
        // 最近使用
        await cmdK(); await typeText('wikipedia'); await pick('Wikipedia'); await enter();
        const op0 = await a.eval(`JSON.stringify(__opened)`).then(JSON.parse);
        want(JSON.stringify(op0[0]) === JSON.stringify(['https://www.wikipedia.org/', 'new']), '应该打开了 Wikipedia：' + JSON.stringify(op0));
        await sleep2(300);
        want(JSON.stringify((await storage(a)).local.palRecent?.[0]) === JSON.stringify({ k: 'u:wikipedia.org', at: (await storage(a)).local.palRecent?.[0]?.at, title: 'Wikipedia', url: 'https://www.wikipedia.org/' }), '最近使用应该存进 palRecent：' + JSON.stringify((await storage(a)).local.palRecent));
        await openHomebase(b, origin, { page: a }); await a.eval(`window.__opened = []; window.openUrl = (u, w) => __opened.push([u, w]); 1`); await sleep2(400);
        await cmdK(); s = await S();
        want(s.heads[0] === '最近使用' && s.rows[0]?.startsWith('Wikipedia') && (s.groups['命令'] || []).length > 0, '刷新后没输入时「最近使用」在最上面、下面有常用命令：' + JSON.stringify(s.groups));
        await typeText('wiki'); s = await S();
        want((s.groups['书签'] || [])[0] === 'Wikipedia', '用过的 Wikipedia 应该排在 Wiki 前面：' + JSON.stringify(s.groups['书签']));
        await esc();
        // 危险命令：恢复默认
        const before = await a.eval(`JSON.stringify(root)`);
        await cmdK(); await typeText('恢复默认');
        want(await pick('恢复默认（当前空间）'), '没选到「恢复默认（当前空间）」');
        await enter(); s = await S();
        want(s.open && s.armed === 1 && /再按一次 Enter 确认/.test(s.rows[s.onIdx]) && /再按一次 Enter 确认/.test(s.live) && await a.eval(`JSON.stringify(root)`) === before, '第一次 Enter 只提示确认、页面不变：' + JSON.stringify(s));
        const low = await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('.pal')))`).then(JSON.parse);
        want(!low.length, '深色主题下确认中的那一行对比度不够：' + JSON.stringify(low));
        await down(); s = await S();
        want(s.armed === 0 && !s.rows.some(r => /再按一次/.test(r)), '换一项应该取消确认：' + JSON.stringify(s.rows));
        await key(a, 'ArrowUp', 'ArrowUp', 38); await enter(); await enter(); await sleep2(500);
        want(await a.eval(`JSON.stringify(root)`) !== before && !(await S()).open, '再按一次 Enter 应该恢复默认');
        const snaps = await a.eval(`JSON.stringify((__hbMock.local.layoutSnapshots || []).map(x => x.reason))`).then(JSON.parse);
        want(snaps.includes('reset'), '恢复默认前应该存一份以前的版本：' + JSON.stringify(snaps));
        want(/以前的版本/.test(await inPage(a, `return H.toast()`)), '恢复默认后应该提示在以前的版本里：' + await inPage(a, `return H.toast()`));
        // 清除最近使用
        await cmdK(); await typeText('清除最近'); await pick('清除命令面板的最近使用'); await enter();
        want((await storage(a)).local.palRecent?.length > 0, '第一次 Enter 不该清除');
        await enter(); await sleep2(300);
        want(!(await storage(a)).local.palRecent && /已清除/.test(await inPage(a, `return H.toast()`)), '再按一次应该清除最近使用');
        // 1000 条书签
        const seed = typical(); const kids = [];
        const W = ['Docs', 'Mail', 'Calendar', 'Notes', 'Drive', 'Photos', 'News', 'Board', '文档', '周报'];
        for (let i = 0; i < 1000; i++) kids.push({ id: String(1000 + i), title: `${W[i % 10]} ${W[(i * 3) % 10]} ${i}`, url: `https://s${i}.example.com/${W[(i * 7) % 10].toLowerCase()}/${i}` });
        kids.push({ id: '3000', title: 'GitHub', url: 'https://github.com/' });
        seed.bookmarks = { id: '0', title: '', children: [{ id: '1', title: '书签栏', children: [{ id: '5', title: '很多', children: kids }] }, { id: '2', title: '其他书签', children: [] }] };
        const { page: c } = await openHomebase(b, origin, { seed });
        try {
          await c.front(); await sleep2(400); // 后台标签页的计时器会被推迟，测速要在前台
          const ms = [];
          for (const q of ['doc', 'gthb', '周报 12', 'zzzz', 'mail cal']) {
            await cmdK(c); await typeText(q, c);
            const done = await c.eval(`(async () => { for (let i = 0; i < 40; i++) { if (pal && pal.input.value === ${JSON.stringify(q)} && !document.querySelector('.pal-wait') && pal.token > 1) return true; await new Promise(r => setTimeout(r, 50)); } return false; })()`);
            ms.push(done ? Math.round(await c.eval(`pal.ms`)) : -1);
            await key(c, 'Escape', 'Escape', 27);
          }
          await cmdK(c); await typeText('gthb', c);
          const settled = await c.eval(`(async () => { for (let i = 0; i < 40; i++) { if (pal && pal.input.value === 'gthb' && !document.querySelector('.pal-wait') && pal.token > 1) return true; await new Promise(r => setTimeout(r, 50)); } return JSON.stringify({ tok: pal?.token, v: pal?.input.value, t: pal?.timer }); })()`);
          want(settled === true, '输入后 2 秒内没有画出结果：' + settled);
          const sc = await S(c);
          want((sc.groups['书签'] || [])[0] === 'GitHub', '1000 条书签里模糊搜索 gthb 应该找到 GitHub：' + JSON.stringify(sc) + await c.eval(`JSON.stringify({ v: pal?.input.value, bm: pal?.bm?.length, ae: document.activeElement?.className })`));
          console.log('    1000 条书签，从输入到书签结果画出来（毫秒）：' + ms.join(' / '));
          want(ms.every(x => x >= 0 && x < 150), '1000 条书签时太慢（毫秒）：' + ms.join(' / '));
        } finally { await c.close(); }
        const errs = a.errors.filter(x => !/favicon|404/.test(x));
        if (errs.length) fails.push('页面报错：' + errs.slice(0, 2).join('；'));
      } finally { await a.close(); }
      return fails;
    },
  },
  /* ================= 独立审查发现的问题（2026-12-24） ================= */
  {
    name: 'sync-new-device',
    desc: '新电脑：同步来的网站不被书签栏的替换、改动后也不推回去盖掉；引导开着时同步才到，关掉引导用同步来的；全新安装后先改了东西、同步才到时，那一份存成副本再推送',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); }, open = [];
      const seedA = { local: { layout: { v: 4, savedAt: 1000, page: { v23: true }, root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'main', type: 'box', role: 'main', lay: { disp: 'grid', cols: 12, maxW: '880px', center: true }, kids: [
        { id: 'm0', type: 'shortcuts', source: 'list', links: [0, 1, 2].map(i => ({ title: 'S' + i, url: `https://s${i}.example.com/` })) }, { id: 'm1', type: 'note', text: 'note-from-A' }] }] } } } };
      try {
        const { page: a } = await openHomebase(b, origin, { seed: seedA }); open.push(a);
        await inPage(a, `savedAt = Date.now(); await pushSync();`);
        const sync = (await storage(a)).sync;
        want(sync.syncMeta?.vv && Object.values(sync.syncMeta.vv)[0] === 1, '推送时应该带上版本向量：' + JSON.stringify(sync.syncMeta));
        const { page: c } = await openHomebase(b, origin, { seed: { onboard: true, sync } }); open.push(c); await c.front();
        want(await c.eval(`locate('m0').n.links.map(l => l.title).join()`) === 'S0,S1,S2', '新电脑应该显示同步来的网站：' + await c.eval(`JSON.stringify(locate('m0').n.links)`));
        await inPage(c, `H.type('note-from-A y'); flushSave(); await pushSync();`); await sleep(200);
        const t = await inPage(c, `return H.syncText()`);
        want(t.includes('s0.example.com') && !t.includes('wikipedia') && t.includes('note-from-A y'), '新电脑改动后推送的应该还是同步来的网站');
        // 引导开着时同步才到
        const { page: d } = await openHomebase(b, origin, { seed: { onboard: true } }); open.push(d); await d.front(); await sleep(600);
        want(await d.eval(`!!onb`), '全新安装应该有引导');
        await d.eval(`chrome.storage.sync.set(${JSON.stringify(sync)})`); await sleep(500);
        want(await d.eval(`!onb && !grpDlg`), '同步到了应该关掉引导');
        await sleep(300);
        want(await d.eval(`JSON.stringify(root).includes('note-from-A')`), '引导关掉后应该是同步来的主页');
        want(/其他电脑/.test(await inPage(d, `return H.toast()`)), '应该说明换成了同步来的主页：' + await inPage(d, `return H.toast()`));
        await inPage(d, `H.type('more'); flushSave(); await pushSync();`); await sleep(200);
        want((await inPage(d, `return H.syncText()`)).includes('s0.example.com'), '之后的改动不该盖掉同步来的网站');
        // 先改了东西，同步才到（那一份的保存时间更早）
        const { page: e } = await openHomebase(b, origin, { seed: {} }); open.push(e); await e.front();
        await inPage(e, `findRole('main').kids.push(mk('note', { text: 'NEW-ON-E' })); save(); flushSave(); clearTimeout(syncT);`);
        await e.eval(`chrome.storage.sync.set(${JSON.stringify(sync)})`); await sleep(200);
        await inPage(e, `await pushSync();`); await sleep(300);
        want((await inPage(e, `return H.syncText()`)).includes('NEW-ON-E') && (await inPage(e, `return H.conflicts()`)).includes('note-from-A'), '没看过的同步版本应该先存成副本再推送：' + await inPage(e, `return H.conflicts()`));
      } finally { for (const p of open) await p.close(); }
      return fails;
    },
  },
  {
    name: 'sync-two-devices',
    desc: '两台电脑先后改动（后推送的没看过先推送的）：被盖掉的那份存成副本并提示，连着推送几次也认得出来；看过再改的不误报；旧的一份盖掉新的会重新推送；没改东西时打开网址不算改动；日夜主题按各自的深浅色换、不来回推送',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); }, open = [];
      const T0 = Date.now() - 864e5;
      const seed = (page = {}) => ({ local: { syncPushedAt: T0, layout: { v: 4, savedAt: T0, page: { v23: true, ...page }, root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'main', type: 'box', role: 'main', lay: { disp: 'grid', cols: 12 }, kids: [
        { id: 'n', type: 'note', text: 'n' }, { id: 't', type: 'todo', items: [{ id: 'a', text: 't', done: false }] }] }] } } } });
      const give = async (from, to) => { const s = (await storage(from)).sync; await to.eval(`chrome.storage.sync.set(${JSON.stringify(s)})`); await sleep(400); };
      try {
        const { page: A } = await openHomebase(b, origin, { seed: seed() }); open.push(A);
        const { page: B } = await openHomebase(b, origin, { seed: seed() }); open.push(B);
        await inPage(A, `H.type('AAAA'); flushSave(); await pushSync();`);
        await inPage(B, `locate('t').n.items[0].done = true; save(); flushSave(); await pushSync(); locate('t').n.items[0].text = 't2'; save(); flushSave(); await pushSync();`);
        await give(B, A);
        want(await A.eval(`locate('t').n.items[0].text`) === 't2', 'A 应该用更新的那份');
        want((await inPage(A, `return H.conflicts()`)).includes('AAAA'), 'A 推送过、B 没看过就盖掉的内容应该在副本里');
        want(/已存为副本/.test(await inPage(A, `return H.toast()`)), '应该提示：' + await inPage(A, `return H.toast()`));
        // 看过再改：不该有副本
        const n0 = JSON.parse(await inPage(A, `return H.conflicts()`)).length;
        await inPage(A, `H.type('from A again'); flushSave(); await pushSync();`); await give(A, B);
        want(await B.eval(`locate('n').n.text`) === 'from A again' && JSON.parse(await inPage(B, `return H.conflicts()`)).length === 0, 'B 没有没推送的改动，直接用 A 的，不该留副本：' + await inPage(B, `return H.conflicts()`));
        await inPage(B, `H.type('from B'); flushSave(); await pushSync();`); await give(B, A);
        want(await A.eval(`locate('n').n.text`) === 'from B' && JSON.parse(await inPage(A, `return H.conflicts()`)).length === n0, '轮流改不该多出副本：' + n0 + ' → ' + await inPage(A, `return JSON.stringify([syncVV, syncDev, remoteMeta, JSON.parse(H.conflicts()).map(c => [c.reason, JSON.stringify(c.layout.root).match(/"text":"[^"]*"/g)])])`));
        // 旧的一份盖掉了同步里新的：重新推送，旧的留副本
        await sleep(3500); // 过了启动后补推的那 3 秒，免得是它碰巧推送的
        await inPage(A, `H.type('NEWEST'); flushSave(); await pushSync();
          const enc = HBSync.encode({ v: 4, page, root: { ...clone(root), kids: [mk('note', { text: 'OLDER' })] } }, savedAt - 5000, HBSync.CHUNK, { otherdev: 7 }); await chrome.storage.sync.set(enc.items);`);
        await sleep(4800);
        want((await inPage(A, `return H.syncText()`)).includes('NEWEST') && (await inPage(A, `return H.conflicts()`)).includes('OLDER'), '更旧的一份盖掉同步后应该重新推送，并把旧的存成副本');
        // 没改东西，从命令面板打开网址
        const at = await A.eval(`savedAt`); await A.eval(`window.openUrl = () => {}; palGo('https://example.com/', false); 1`);
        want(await A.eval(`savedAt`) === at, '没有改动时打开网址不该更新保存时间');
        // 日夜主题：一台浅色一台深色
        const dn = { dayNight: { on: true, by: 'system', dayAt: '07:00', nightAt: '19:00', day: 'default', night: 'night', last: 'day' } };
        const { page: L } = await openHomebase(b, origin, { seed: seed(dn) }); open.push(L);
        const { page: D } = await openHomebase(b, origin, { seed: seed(dn) }); open.push(D);
        for (const [x, v] of [[L, 'light'], [D, 'dark']]) { await x.send('Emulation.setFocusEmulationEnabled', { enabled: true }); await x.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] }); }
        await sleep(500);
        want(await D.eval(`page.mode`) === 'dark', '深色的电脑应该换成夜间主题');
        await inPage(D, `flushSave(); await pushSync();`); await give(D, L);
        want(await L.eval(`page.dayNight.last + '/' + (page.mode !== 'dark')`) === 'day/true', '浅色的电脑收到后应该还是白天的主题：' + await L.eval(`page.mode + '/' + page.dayNight.last`));
        want(await L.eval(`savedAt === pushedAt && !saveT && !syncT`), '只换主题不算改动，不该推送');
        await L.reload(); await L.eval(`__hbWaitReady(20000)`); await sleep(500);
        want(await L.eval(`savedAt === pushedAt && !saveT && !syncT && page.mode !== 'dark'`), '刷新后也不该推送');
      } finally { for (const p of open) await p.close(); }
      return fails;
    },
  },
  {
    name: 'links-safe-edit',
    desc: '网站图标：设了「最多显示」时排序不丢没显示的；改网站的弹窗开着时别的标签页存了改动，保存仍然生效，网站已删就提示；右击修改有标签和图标；删 Chrome 书签能撤销、放回原来的位置；窗口窄时固定列数的不被裁掉；带空格的书签文件夹能排除；书签栏的 id 不是 1、有两套书签栏时都能用',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); }, open = [];
      const links = (n) => Array.from({ length: n }, (_, i) => ({ title: 'S' + i, url: `https://s${i}.example.com/` }));
      const seed = (kids) => ({ local: { layout: { v: 4, savedAt: 1000, page: { v23: true, sync: false }, root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'main', type: 'box', role: 'main', lay: { disp: 'grid', cols: 12, maxW: '880px', center: true }, kids }] } } } });
      try {
        const { page: a } = await openHomebase(b, origin, { seed: seed([{ id: 's', type: 'shortcuts', source: 'list', links: links(8), limit: 4 }]) }); open.push(a); await a.front();
        await inPage(a, `const src = await linkSource(locate('s').n); src.reorder(['L1', 'L2', 'L0', 'L3']); flushSave();`);
        want(await a.eval(`locate('s').n.links.map(l => l.title).join()`) === 'S1,S2,S0,S3,S4,S5,S6,S7', '排序后没显示的也要在：' + await a.eval(`locate('s').n.links.map(l => l.title).join()`));
        // 弹窗开着时别的标签页存了改动（还把前面的网站删了一个）
        const edit = (title) => inPage(a, `setEditing(true); await new Promise(r => setTimeout(r, 300)); const t = [...document.querySelectorAll('.tile')].find(x => x._l?.title === '${title}'); t.querySelector('.name').click(); await new Promise(r => setTimeout(r, 100)); return !document.querySelector('#modal').hidden;`);
        const other = (js) => inPage(a, `const L = clone(__hbMock.local.layout); const n = L.root.kids[0].kids[0]; ${js}; L.savedAt = savedAt + 5; takeLocal(L); await new Promise(r => setTimeout(r, 150));`);
        want(await edit('S2'), '弹窗应该打开');
        await other(`n.links.shift()`);
        await inPage(a, `document.querySelector('#fName').value = 'Renamed'; document.querySelector('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 400));`);
        want(await a.eval(`locate('s').n.links.map(l => l.title).join()`) === 'Renamed,S0,S3,S4,S5,S6,S7', '别处改过后保存应该改到对的网站：' + await a.eval(`locate('s').n.links.map(l => l.title).join()`));
        await edit('S0'); await other(`n.links = n.links.filter(l => l.title !== 'S0')`);
        await inPage(a, `document.querySelector('#fName').value = 'X'; document.querySelector('#tileForm').requestSubmit(); await new Promise(r => setTimeout(r, 300));`);
        want(/没有改/.test(await inPage(a, `return H.toast()`)) && !(await a.eval(`JSON.stringify(root).includes('"X"')`)), '网站已经不在了应该提示');
        want(await inPage(a, `setEditing(false); await new Promise(r => setTimeout(r, 300)); const t = document.querySelector('.tile[data-id]'); ctxLink(t).find(x => x.t === '修改网站…').run(); const ok = !document.querySelector('#fMore').hidden; closeModal(); return ok;`), '右击修改网站应该也能改标签和图标');
        // Chrome 书签
        const { page: c } = await openHomebase(b, origin, { seed: seed([{ id: 's', type: 'shortcuts', source: 'bookmarks', folder: '常用' }]) }); open.push(c); await c.front();
        const urls = () => c.eval(`BM.getChildren('10').then(k => k.map(x => x.title).join())`), was = await urls();
        await inPage(c, `const src = await linkSource(locate('s').n); await src.remove('13');`);
        want(!(await urls()).includes('MDN') && /已从 Chrome 书签里删除「MDN」/.test(await inPage(c, `return H.toast()`)), '删书签应该提示：' + await inPage(c, `return H.toast()`));
        await c.eval(`document.querySelector('.toast button').click()`); await sleep(300);
        want(await urls() === was, '撤销应该放回原来的位置：' + await urls());
        // 窄窗口
        const { page: d } = await openHomebase(b, origin, { seed: seed([{ id: 's', type: 'shortcuts', source: 'list', links: links(10), cols: 5, tileW: 112 }]) }); open.push(d); await d.front();
        const cut = async (w) => { await d.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: false }); await sleep(250); return d.eval(`JSON.stringify([Math.min(...[...document.querySelectorAll('.tile')].map(x => x.getBoundingClientRect().left)) >= 0, Math.max(...[...document.querySelectorAll('.tile')].map(x => x.getBoundingClientRect().right)) <= innerWidth, new Set([...document.querySelectorAll('.tile')].map(x => Math.round(x.getBoundingClientRect().left))).size])`); };
        want(/^\[true,true,[23]\]$/.test(await cut(390)), '390 px 宽时网站不该被裁掉：' + await cut(390));
        want(await cut(1200) === '[true,true,5]', '够宽时还是每行 5 个：' + await cut(1200));
        // 书签栏的 id 不是 1，账号和本机两套
        const F = (id, title, children, x = {}) => ({ id, title, children, ...x }), U = (id, title) => ({ id, title, url: `https://${title.toLowerCase().replace(/\W/g, '')}.example/` });
        const bookmarks = F('0', '', [F('1', '本机的书签栏', [], { folderType: 'bookmarks-bar', syncing: false }), F('77', '账号的书签栏', [U('80', 'Acc'), F('81', 'My Work', [U('82', 'Deep')]), F('83', 'Work', [])], { folderType: 'bookmarks-bar', syncing: true }), F('2', '其他', [])]);
        const { page: e } = await openHomebase(b, origin, { seed: { bookmarks, without: ['topSites'] } }); open.push(e); await e.front();
        const got = await inPage(e, `const a = (await topFolders()).map(f => f.title).join(); let s = null; walk(root, n => { if (!s && n.type === 'shortcuts') s = n; }); const box = await R.folders(mk('folders', { exclude: 'My Work' })); return JSON.stringify([BARS, a, s.links.map(l => l.title).join(), [...document.querySelectorAll('.bm-btn')].map(x => x.textContent).join(), [...box.querySelectorAll('.chip')].map(x => x.textContent).join()]);`);
        want(got === JSON.stringify([['77', '1'], 'My Work,Work', 'Acc,Deep', 'Acc,My Work,Work', 'Work']), '两套书签栏：' + got);
      } finally { for (const p of open) await p.close(); }
      return fails;
    },
  },
  {
    name: 'typing-safe',
    desc: '打字时不出岔子：鼠标停在搜索框下面时回车搜的是输入的字；网址识别；清空过的搜索记录不会从别的标签页回来、删过的再搜能记；对话框开着时退格不删模块；重画时没提交的字、光标都在，提交过的不会又冒出来；输入法选词时不重画、Esc 不关面板',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); }, open = [];
      const seed = { local: { searchHist: ['cat food', '旧的'], layout: { v: 4, savedAt: 1000, page: { v23: true, sync: false }, root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col' }, kids: [{ id: 'main', type: 'box', role: 'main', lay: { disp: 'grid', cols: 12, maxW: '880px', center: true }, kids: [
        { id: 'q', type: 'search', suggest: false }, { id: 's', type: 'shortcuts', links: [{ title: 'A', url: 'https://a.example/' }] }, { id: 't', type: 'todo', items: [{ id: '1', text: 'one', done: false }] }, { id: 'n', type: 'note', text: '' }, { id: 'p', type: 'project', pname: 'P' }] }] } } } };
      const key = async (p, k, code, vk, extra = {}) => { await p.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, ...(k === 'Enter' ? { text: '\r' } : {}), ...extra }); await p.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, ...extra }); };
      const type = (p, s) => p.send('Input.insertText', { text: s });
      try {
        const { page: a } = await openHomebase(b, origin, { seed }); open.push(a); await a.front();
        await a.eval(`window.__opened = []; window.openUrl = (u) => { __opened.push(u); }; 1`);
        const r = JSON.parse(await a.eval(`(() => { const r = document.querySelector('form.search').getBoundingClientRect(); return JSON.stringify([r.left + 120, r.bottom + 64]); })()`));
        await a.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: r[0], y: r[1] });
        await a.eval(`document.querySelector('form.search input').focus(); 1`); await type(a, 'cat'); await sleep(500);
        want(await a.eval(`document.querySelectorAll('.suggest .sg').length > 1`), '应该有下拉');
        await key(a, 'Enter', 'Enter', 13); await sleep(300);
        want(/q=cat$/.test(await a.eval(`__opened.join()`)), '鼠标没动过，回车应该搜输入的 cat：' + await a.eval(`__opened.join()`));
        // 命令面板和搜索框用同一套网址识别
        await inPage(a, `__opened.length = 0; for (const v of ['localhost:3000', 'node.js']) { const f = document.querySelector('form.search'); f.querySelector('input').value = v; f._close(); f.requestSubmit(); await new Promise(r => setTimeout(r, 150)); }`);
        want(await a.eval(`__opened[0] === 'http://localhost:3000' && __opened[1].includes('google.com/search?q=node.js')`), '网址识别：' + await a.eval(`__opened.join(' ')`));
        // 搜索记录
        const { page: c } = await openHomebase(b, origin, { context: a.ctx }); open.push(c);
        await a.eval(`getHist()`); await c.eval(`clearHist()`); await sleep(300); await a.eval(`addHist('x')`);
        want(JSON.stringify((await storage(a)).local.searchHist) === '["x"]', '别的标签页清空后不该又回来：' + JSON.stringify((await storage(a)).local.searchHist));
        await a.front(); // 刚才开了另一个标签页，这个在后台，计时器会被推迟
        await a.eval(`delHist('x').then(() => addHist('x'))`);
        want((await a.eval(`getAllSearches().then(x => x.join())`)).includes('x'), '删过的再搜一次应该能记下来');
        // 退格
        await inPage(a, `setEditing(true); await new Promise(r => setTimeout(r, 300)); select('s'); openGroupEdit(locate('s').n); await new Promise(r => setTimeout(r, 100)); document.activeElement.blur();`);
        await key(a, 'Backspace', 'Backspace', 8); await sleep(150);
        want(await a.eval(`!!locate('s') && !!grpDlg`), '对话框开着时退格不该删后面的模块');
        await inPage(a, `closeGroupDlg(); setEditing(false); await new Promise(r => setTimeout(r, 400));`);
        // 重画
        await a.eval(`document.querySelector('.node[data-id="t"] .todo-add').focus(); 1`); await type(a, 'half');
        await a.eval(`render()`); await sleep(100);
        want(await a.eval(`const e = document.activeElement; e.className + '/' + e.value + '/' + e.selectionStart`) === 'todo-add/half/4', '重画后没提交的字和光标应该在：' + await a.eval(`document.activeElement.className + '/' + document.activeElement.value`));
        await key(a, 'Enter', 'Enter', 13); await key(a, 'Enter', 'Enter', 13); await sleep(400);
        want(await a.eval(`locate('t').n.items.map(x => x.text).join() + '/' + document.querySelector('.node[data-id="t"] .todo-add').value`) === 'one,half/', '连按两次回车只加一条，输入框清空：' + await a.eval(`locate('t').n.items.map(x => x.text).join()`));
        await a.eval(`document.querySelector('.node[data-id="p"] .pj-add').focus(); 1`); await type(a, 'step'); await key(a, 'Enter', 'Enter', 13); await sleep(400);
        want(await a.eval(`locate('p').n.steps.length + '/' + document.querySelector('.node[data-id="p"] .pj-add').value`) === '1/', '项目卡加一步后输入框应该是空的：' + await a.eval(`locate('p').n.steps.length + '/' + document.querySelector('.node[data-id="p"] .pj-add').value`));
        await a.eval(`document.querySelector('.node[data-id="t"] .todo-cb').click(); document.querySelector('.node[data-id="n"] textarea').focus(); 1`);
        for (const ch of ['hel', 'lo ', 'wor', 'ld']) { await type(a, ch); await sleep(110); }
        await a.eval(`render()`); await type(a, '!'); await sleep(400);
        want(await a.eval(`locate('n').n.text + '/' + document.activeElement.value`) === 'hello world!/hello world!', '勾完待办马上写便签，字应该都在：' + await a.eval(`locate('n').n.text`));
        // 输入法
        await a.eval(`document.activeElement.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })); window.__ta = document.activeElement; render(); 1`); await sleep(150);
        want(await a.eval(`__ta.isConnected`), '输入法选词时不该重画');
        await a.eval(`__ta.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true })); 1`); await sleep(300);
        want(await a.eval(`!__ta.isConnected && document.activeElement.value === 'hello world!'`), '选完词应该补上重画，光标还在');
        await a.eval(`openPalette(); 1`); await sleep(100); await key(a, 'Escape', 'Escape', 229); await sleep(100);
        want(await a.eval(`!!pal`), '输入法选词时按 Esc 不该关掉命令面板'); await a.eval(`closePalette(); 1`);
      } finally { for (const p of open) await p.close(); }
      return fails;
    },
  },
  {
    name: 'recovery-list',
    desc: '「以前的版本」里能找回冲突副本（只列这个空间的）、下载读不了的和修正前的原数据、删除能撤销；导入带多个空间的备份后按撤销会整个换回；恢复默认不删别的空间还在用的背景图；移除背景图片能撤销',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const seed = typical(), IMG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
      const L = (t) => ({ v: 4, page: structuredClone(seed.local.layout.page), root: { id: 'root', type: 'box', kids: [{ id: 'z', type: 'note', text: t }] } });
      seed.local.layoutConflicts = [{ at: 5000, reason: 'sync', space: 'default', layout: L('COPY-MINE') }, { at: 6000, reason: 'tab', space: 'other', layout: L('COPY-OTHER') }];
      seed.local.layoutBroken = { at: 7000, layout: { root: 'BROKEN-RAW' } };
      const { page: a } = await openHomebase(b, origin, { seed });
      try {
        await a.front(); await inPage(a, `openSnapshots(); await new Promise(r => setTimeout(r, 400));`);
        const rows = () => inPage(a, `return JSON.stringify([...document.querySelectorAll('#snapList li')].map(x => x.textContent))`).then(JSON.parse);
        let r = await rows();
        want(r.filter(x => /两台电脑都改了/.test(x)).length === 1 && !r.some(x => /另一个标签页同时改/.test(x)), '应该列出这个空间的冲突副本：' + JSON.stringify(r));
        want(r.some(x => /读不了的布局/.test(x)), '应该列出读不了的原数据：' + JSON.stringify(r));
        const raw = await inPage(a, `return JSON.stringify(await H.grab(() => document.querySelector('#snapList [data-raw] button').click()))`);
        want(raw.includes('BROKEN-RAW'), '下载的应该是原数据：' + raw);
        const btn = (t) => inPage(a, `const li = [...document.querySelectorAll('#snapList li')].find(x => /两台电脑都改了/.test(x.textContent)); [...li.querySelectorAll('button')].find(x => x.textContent === '${t}').click(); await new Promise(r => setTimeout(r, 400));`);
        await btn('删除'); want(!(await rows()).some(x => /两台电脑都改了/.test(x)) && (await storage(a)).local.layoutConflicts.length === 1, '删除只删这一份');
        await a.eval(`document.querySelector('.toast button').click()`); await sleep(400); want((await rows()).some(x => /两台电脑都改了/.test(x)), '撤销应该放回来');
        await btn('恢复'); await inPage(a, `[...document.querySelectorAll('.gcard .row button')].find(x => x.textContent === '恢复').click(); await new Promise(r => setTimeout(r, 600));`);
        want(await a.eval(`JSON.stringify(root).includes('COPY-MINE')`), '应该能恢复冲突副本');
        want(await a.eval(`JSON.stringify(__hbA11y.unnamed(document.querySelector('#side')))`) === '[]' && await a.eval(`JSON.stringify(__hbA11y.lowContrast(document.querySelector('#snapList')))`) === '[]', '列表里没有无名控件、对比度够');
        // 导入带多个空间的备份，按撤销
        const before = await a.eval(`JSON.stringify([page, root, spaces.list.map(x => x.id), shown])`);
        await inPage(a, `const bk = JSON.parse(JSON.stringify(HBBackup.buildBackup({ page, root: { id: 'root', type: 'box', kids: [{ id: 'k', type: 'note', text: 'BACKUP-WORK' }] }, spaces: { v: 1, active: 'work', list: [{ id: 'default', name: '' }, { id: 'work', name: '工作' }], data: { default: { v: 4, page, root } } } }, {}))); await H.importText(JSON.stringify(bk));`);
        want(await a.eval(`shown === 'work' && JSON.stringify(root).includes('BACKUP-WORK') && !document.querySelector('#undoBtn').disabled`), '导入后应该是备份里的工作空间，能撤销');
        await inPage(a, `document.querySelector('#undoBtn').click(); await new Promise(r => setTimeout(r, 900));`);
        want(await a.eval(`JSON.stringify([page, root, spaces.list.map(x => x.id), shown])`) === before, '撤销应该连空间一起换回导入前');
        // 背景图
        await inPage(a, `bgImage = '${IMG}'; await chrome.storage.local.set({ bgImage }); page.bgType = 'image'; commit(); flushSave(); createSpace(false); await new Promise(r => setTimeout(r, 600)); resetPage(); flushSave(); await new Promise(r => setTimeout(r, 300));`);
        want((await storage(a)).local.bgImage === IMG && await a.eval(`bgImage`) === IMG, '别的空间还在用背景图，恢复默认不该删');
        await inPage(a, `await goSpace('default'); page.bgType = 'image'; setEditing(true); selId = null; tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 400)); H.sideBtn('移除图片').click(); await new Promise(r => setTimeout(r, 200));`);
        want(!(await storage(a)).local.bgImage && /已移除背景图片/.test(await inPage(a, `return H.toast()`)), '移除图片应该有提示');
        await a.eval(`document.querySelector('.toast button').click()`); await sleep(200); want((await storage(a)).local.bgImage === IMG, '撤销应该放回图片');
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'popup-before-layout',
    desc: '刚装好、跳过引导、什么都没改时，工具栏弹窗也能加网站：先记下，打开主页时放进网站图标并保存；再点一次能取消；引导开着时等引导关了再加',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); };
      const { page: a } = await openHomebase(b, origin, { seed: { onboard: true } });
      const pop = async (url, title) => { const q = await b.newPage({ context: a.ctx }); await q.addInit(`window.__HB_TAB = ${JSON.stringify({ url, title })};`); await q.goto(origin + '/ext/popup.html'); for (let i = 0; i < 40 && !(await q.eval(`document.body.dataset.ready === '1'`)); i++) await sleep(100); return q; };
      try {
        await a.front(); await sleep(500);
        const q = await pop('https://blog.example/post', 'A post – Blog');
        want(await q.eval(`!document.querySelector('#add').disabled && document.querySelector('#note').hidden`), '还没有布局时按钮也该能用：' + await q.eval(`document.querySelector('#note').textContent`));
        await q.eval(`document.querySelector('#add').click()`); await sleep(200);
        want(/打开新标签页就能看到/.test(await q.eval(`document.querySelector('#note').textContent`)) && /点击移除/.test(await q.eval(`document.querySelector('#add').textContent`)), '应该说已添加');
        await q.eval(`document.querySelector('#add').click()`); await sleep(200);
        want(!(await storage(a)).local.popupPending, '再点一次应该取消');
        await q.eval(`document.querySelector('#add').click()`); await sleep(200); await q.close({ keepContext: true });
        want((await storage(a)).local.popupPending?.length === 1, '引导还开着：先不加');
        await a.front(); await a.eval(`closeGroupDlg()`); await sleep(900);
        const st = (await storage(a)).local;
        want(JSON.stringify(st.layout || '').includes('blog.example/post') && !st.popupPending, '关掉引导后应该放进主页并保存：' + JSON.stringify(st.popupPending));
        want(await a.eval(`[...document.querySelectorAll('.tile')].some(x => x.href === 'https://blog.example/post')`), '页面上应该看得到');
        const q2 = await pop('https://two.example/', 'Two'); await q2.eval(`document.querySelector('#add').click()`); await sleep(300);
        want(JSON.stringify((await storage(a)).local.layout).includes('two.example'), '有布局以后直接写进布局'); await q2.close({ keepContext: true });
      } finally { await a.close(); }
      return fails;
    },
  },
  {
    name: 'weather-places',
    desc: '天气的城市：伦敦默认是英国的；编辑面板列出同名的地方，选一个就换、改城市名后重新选；坏数据不露程序报错；分享时去掉坐标；导入别人的布局时说清搜索框会换成哪个网站、头像从哪来；主体只有便签时不缩成窄条；过了零点换成今天；世界时钟的时差准确；没有空格的长文字不撑出横向滚动',
    async run(b, origin) {
      const fails = [], want = (ok, msg) => { if (!ok) fails.push(msg); }, open = [];
      const seed = (kids) => ({ local: { layout: { v: 4, savedAt: 1000, page: { v23: true, sync: false }, root: { id: 'root', type: 'box', role: 'root', lay: { disp: 'flex', dir: 'col', items: 'stretch' }, kids: [{ id: 'main', type: 'box', role: 'main', lay: { disp: 'grid', cols: 12, maxW: '880px', center: true, p: [50, 24, 90, 24] }, kids }] } } } });
      const GEO = { results: [{ name: '伦敦', latitude: 42.98, longitude: -81.23, country: '加拿大', admin1: '安大略', population: 422324 }] };
      try {
        const { page: a } = await openHomebase(b, origin, { seed: seed([{ id: 'w', type: 'weather', city: '', lay: { span: 12 } }]) }); open.push(a); await a.front();
        const f = a.fakes; let bad = false;
        a.fakes = (u) => u.includes('geocoding') ? { type: 'application/json', body: JSON.stringify(decodeURIComponent(u).includes('name=伦敦&') ? GEO : {}) } : bad && u.includes('forecast') ? { type: 'application/json', body: '{"current":{"temperature_2m":1}}' } : f(u);
        await inPage(a, `setEditing(true); locate('w').n.city = '伦敦'; commit(); select('w'); await new Promise(r => setTimeout(r, 1500));`);
        want(/伦敦 · 英国/.test(await a.eval(`document.querySelector('.wx-d')?.textContent || ''`)) && a.external.some(x => /forecast\?latitude=51\.51/.test(x)), '伦敦应该是英国的：' + await a.eval(`document.querySelector('.wx')?.textContent`));
        const picks = () => a.eval(`JSON.stringify([...document.querySelectorAll('.wx-place')].map(x => [x.textContent, x.ariaPressed]))`);
        want(await picks() === JSON.stringify([['伦敦 · 英国', 'true'], ['伦敦 · 安大略 · 加拿大', 'false']]), '应该列出两个伦敦：' + await picks());
        await inPage(a, `document.querySelectorAll('.wx-place')[1].click(); await new Promise(r => setTimeout(r, 1500));`);
        want(/加拿大/.test(await a.eval(`document.querySelector('.wx-d')?.textContent || ''`)) && a.external.some(x => /latitude=42\.98/.test(x)) && /安大略 · 加拿大","true"/.test(await picks()), '选加拿大的应该换过去：' + await picks());
        const sh = await inPage(a, `const r = HBBackup.shareLayout({ page, root }, { defaults: { weather: TYPES.weather.def }, safe: {} }); return JSON.stringify(r.root);`);
        want(!sh.includes('42.98') && !sh.includes('伦敦'), '分享时应该去掉城市和坐标');
        await inPage(a, `const i = [...document.querySelectorAll('#sideBody input')].find(x => x.value === '伦敦'); i.value = '没有的地方'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); await new Promise(r => setTimeout(r, 1500));`);
        want(await a.eval(`locate('w').n.geo`) === null, '改了城市名，以前选的地点应该作废：' + await a.eval(`JSON.stringify(locate('w').n.geo)`));
        want(/找不到/.test(await a.eval(`document.querySelector('.wx').textContent`)), '找不到时应该说：' + await a.eval(`document.querySelector('.wx').textContent`));
        bad = true; await inPage(a, `locate('w').n.city = '伦敦'; for (const k in wxMem) delete wxMem[k]; await chrome.storage.local.remove('wxCache'); commit(); await new Promise(r => setTimeout(r, 1500));`);
        want(/没有返回数据/.test(await a.eval(`document.querySelector('.wx').textContent`)), '残缺的数据应该好好说：' + await a.eval(`document.querySelector('.wx').textContent`));
        // 导入说明
        const notes = await inPage(a, `return JSON.stringify(tplNotes(HBTpl.inspect({ app: 'Homebase', kind: 'layout', tpl: 1, v: 4, page: {}, root: { id: 'root', type: 'box', kids: [{ type: 'search', engine: 'custom', custom: 'https://evil.example/?q=%s', placeholder: '在 Google 中搜索' }, { type: 'avatar', avatarType: 'url', avatarUrl: 'https://track.example/a.png' }] } }, tplCtx())))`);
        want(/evil\.example/.test(notes) && /track\.example/.test(notes), '导入前应该说搜索会发给谁、头像从哪来：' + notes);
        // 宽度、长文字、时差
        const long = 'x'.repeat(300);
        const { page: c } = await openHomebase(b, origin, { seed: seed([{ id: 'n', type: 'note', text: '' }, { id: 'tx', type: 'text', text: long }, { id: 'cd', type: 'countdown', title: long, date: '2030-01-01' }, { id: 'z', type: 'worldclock', zones: 'K = Asia/Kathmandu' }]) }); open.push(c); await c.front();
        await c.send('Emulation.setTimezoneOverride', { timezoneId: 'Asia/Shanghai' }); await c.eval(`tick()`);
        want(/^-2\.25 小时/.test(await c.eval(`[...document.querySelectorAll('.wc-d')].pop().textContent`)), '尼泊尔比上海晚 2.25 小时：' + await c.eval(`[...document.querySelectorAll('.wc-d')].pop().textContent`));
        want(await c.eval(`document.documentElement.scrollWidth <= innerWidth`), '长文字不该撑出横向滚动：' + await c.eval(`document.documentElement.scrollWidth + '/' + innerWidth`));
        const { page: d } = await openHomebase(b, origin, { seed: seed([{ id: 'n', type: 'note', text: '' }]) }); open.push(d); await d.front();
        want(await d.eval(`Math.round(document.querySelector('.node[data-id="main"]').getBoundingClientRect().width)`) === 880, '只有便签时主体也该是 880 宽：' + await d.eval(`document.querySelector('.node[data-id="main"]').getBoundingClientRect().width`));
        // 零点
        await inPage(d, `findRole('main').kids.push(mk('focus', { focus: { date: todayKey(), text: 'yesterday-goal' } })); await render(); tickDay = 'x'; const D = Date; const at = D.now() + 864e5; window.Date = class extends D { constructor(...a) { super(...(a.length ? a : [at])); } static now() { return at; } }; tick(); await new Promise(r => setTimeout(r, 300));`);
        want(!(await d.eval(`document.querySelector('#page').textContent.includes('yesterday-goal')`)), '过了零点，昨天的专注不该还在');
      } finally { for (const p of open) await p.close(); }
      return fails;
    },
  },
];
