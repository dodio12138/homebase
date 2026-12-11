/* 保存与冲突的场景测试（HB-004）：关页、刷新、多个标签页、同步。
 * 每个场景返回失败说明的数组，空数组表示通过。所有数据都是虚构的。
 * 「不丢」的标准：改动要么在存储的布局里，要么在冲突副本 layoutConflicts 里，并且有提示。 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openHomebase } from './hb.mjs';

const FIX = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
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
  };`;
const inPage = (page, body) => page.eval(`(async () => { ${H}\n${body} })()`);
/* 读模拟存储：从 localStorage 取（关掉的页面写进去的也算） */
const storage = (page) => page.eval(`JSON.parse(localStorage.getItem('__hbMock'))`);
const has = (obj, text) => JSON.stringify(obj ?? null).includes(text);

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
        await sleep(400);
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
];
