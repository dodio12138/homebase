/* Homebase 工具栏弹窗：把当前网页加到主页的「网站图标」模块（来源是「快捷方式」的），或打开 / 编辑主页。
 * HB-029：可以选加到哪个工作空间的哪个模块（HBQuick，core/quickadd.js），记住上一次的选择（popupTarget）；
 * 已经加过的网站会说出加在哪里。每次写入前重新读一遍存储，不会盖掉同时开着的主页刚存的改动。
 * HB-033：「稍后读」把当前网页加到主页「继续工作」的稍后读（HBShelf，core/shelf.js）；已经在里面时再点一下移除。 */
const $ = (s) => document.querySelector(s);
const i18n = (s) => (window.HB_I18N && window.HB_I18N[s]) || s;
const i18nf = (s, ...a) => i18n(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
window.hbTranslateDom?.(document.body);
$('#ver').textContent = 'v' + chrome.runtime.getManifest().version;

let pending = []; // 还没有布局时（刚装好、没改过主页）先记在这里，主页打开时放进去（app.js 的 takePending）
let layout = null, spaces = null, tab = null, list = [], cur = null, last = null;
const spaceName = (e) => e?.name || (e?.id === HBQuick.DEFAULT_ID ? i18n('默认空间') : i18n('未命名空间'));
const modLabel = (n, i, total) => n.title || (total > 1 ? i18nf('网站图标 {0}', i + 1) : i18n('网站图标'));
const where = (t) => list.some(x => x.space !== list[0].space) ? `${t.spaceName} › ${t.label}` : t.label;
const same = (a, b) => !!a && !!b && a.space === b.space && a.node === b.node;

async function load() {
  const got = await chrome.storage.local.get(['layout', 'spaces', 'popupTarget', 'popupPending']);
  ({ layout = null, spaces = null, popupTarget: last = null } = got);
  pending = Array.isArray(got.popupPending) ? got.popupPending : [];
  list = HBQuick.targets(layout, spaces, { names: spaceName, label: modLabel });
  cur = list.find(t => same(t, cur)) || HBQuick.pick(list, last, spaces?.active || layout?.space || HBQuick.DEFAULT_ID);
}

function fillSelect() {
  const sel = $('#where'), row = $('#whereRow');
  row.hidden = list.length < 2;
  sel.textContent = '';
  // 选项直接写「空间 › 模块」：收起来时也看得出是哪个空间（只有一个空间时只写模块）
  list.forEach((t, i) => {
    const o = document.createElement('option');
    o.value = String(i); o.textContent = where(t);
    sel.append(o);
    if (same(t, cur)) o.selected = true;
  });
}

function paint() {
  const btn = $('#add'), note = $('#note');
  note.hidden = true;
  if (!layout) {
    const has = pending.some(l => HBQuick.normUrl(l.url) === HBQuick.normUrl(tab.url));
    btn.disabled = false; btn.classList.toggle('added', has);
    btn.querySelector('span').textContent = has ? i18n('已在主页 · 点击移除') : i18n('添加到主页');
    return;
  }
  if (!cur) {
    btn.disabled = true; btn.querySelector('span').textContent = i18n('添加到主页');
    note.hidden = false;
    note.textContent = i18n('主页上还没有「快捷方式」模块：编辑布局 → 结构 → 添加模块 →「网站图标」。');
    return;
  }
  const hits = HBQuick.hits(layout, spaces, list, tab.url);
  const here = hits.some(t => same(t, cur));
  btn.disabled = false;
  btn.classList.toggle('added', here);
  btn.querySelector('span').textContent = here ? i18n('已在主页 · 点击移除') : i18n('添加到主页');
  btn.querySelector('svg').innerHTML = here ? '<path d="m5 12.5 4.5 4.5L19 7"/>' : '<path d="M12 5v14M5 12h14"/>';
  const elsewhere = hits.filter(t => !same(t, cur));
  if (elsewhere.length) { note.hidden = false; note.textContent = i18nf('已经加在：{0}', elsewhere.map(where).join('、')); }
}

/* 改一处：先重新读存储（主页可能刚存过），在最新的数据上改，再写回去 */
async function change(op) {
  const t = cur && { space: cur.space, node: cur.node };
  await load();
  const target = t && list.find(x => same(x, t));
  if (!target) { fillSelect(); paint(); return null; }
  cur = target;
  const r = op(target);
  if (!r) return null;
  await chrome.storage.local.set(r.changed === 'layout' ? { layout: r.layout } : { spaces: r.spaces });
  layout = r.layout; spaces = r.spaces;
  list = HBQuick.targets(layout, spaces, { names: spaceName, label: modLabel });
  cur = list.find(x => same(x, t)) || cur;
  fillSelect(); paint();
  return r;
}

(async () => {
  let tabs;
  [, tabs = []] = await Promise.all([load(), chrome.tabs.query({ active: true, currentWindow: true })]);
  tab = tabs[0];
  if (layout?.page?.accent) document.documentElement.style.setProperty('--accent', layout.page.accent);
  if (!tab || !/^https?:/.test(tab.url || '')) { $('#cant').hidden = false; document.body.dataset.ready = '1'; return; }
  const host = new URL(tab.url).hostname.replace(/^www\./, '');
  $('#cur').hidden = false;
  $('#fav').src = `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(tab.url)}&size=32`;
  // 「页面 – 网站名」这类标题，优先取较短的网站名
  const parts = (tab.title || '').split(/ [-–—|·] /).map(x => x.trim()).filter(Boolean);
  const lastPart = parts[parts.length - 1] || '';
  $('#title').value = (parts.length > 1 && lastPart.length <= 16 && !lastPart.includes('@') ? lastPart : parts[0] || host).slice(0, 40);
  $('#host').textContent = host;
  fillSelect(); paint();
  paintLater(await laterState());
  document.body.dataset.ready = '1';
})();

$('#where').onchange = (e) => { cur = list[+e.target.value] || cur; paint(); };
$('#add').onclick = async () => {
  if (!tab) return;
  await load(); // 弹窗开着时主页可能刚存了布局
  if (!layout) {
    const k = HBQuick.normUrl(tab.url), has = pending.some(l => HBQuick.normUrl(l.url) === k);
    pending = has ? pending.filter(l => HBQuick.normUrl(l.url) !== k) : [...pending, { title: $('#title').value.trim() || new URL(tab.url).hostname, url: tab.url }].slice(-50);
    if (pending.length) await chrome.storage.local.set({ popupPending: pending }); else await chrome.storage.local.remove('popupPending');
    paint();
    if (!has) { const n = $('#note'); n.hidden = false; n.textContent = i18n('已添加，打开新标签页就能看到。'); }
    return;
  }
  if (!cur) return fillSelect(), paint();
  const here = HBQuick.hits(layout, spaces, list, tab.url).some(t => same(t, cur));
  const title = $('#title').value.trim() || new URL(tab.url).hostname;
  const r = await change((t) => here ? HBQuick.remove(layout, spaces, t, tab.url) : HBQuick.add(layout, spaces, t, { title, url: tab.url }));
  if (!r) return;
  if (!here) {
    await chrome.storage.local.set({ popupTarget: { space: cur.space, node: cur.node } });
    const n = $('#note'); n.hidden = false;
    n.textContent = list.length > 1 ? i18nf('已添加到「{0}」，打开新标签页就能看到。', where(cur)) : i18n('已添加，打开新标签页就能看到。');
  }
};
$('#title').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('#add').click(); } };
$('#title').onchange = async () => {
  if (!cur || !tab || !HBQuick.hits(layout, spaces, list, tab.url).some(t => same(t, cur))) return;
  const title = $('#title').value.trim();
  if (title) await change((t) => HBQuick.rename(layout, spaces, t, tab.url, title));
};
/* 稍后读（HB-033）：只存网址和标题 */
async function laterState() { const { shelf } = await chrome.storage.local.get('shelf'); return HBShelf.clean(shelf).shelf; }
function paintLater(s) {
  const has = HBShelf.hasLater(s, tab.url), b = $('#later');
  b.classList.toggle('added', has);
  b.querySelector('span').textContent = has ? i18n('已在稍后读 · 点击移除') : i18n('稍后读');
}
$('#later').onclick = async () => {
  if (!tab) return;
  const s = await laterState(), has = HBShelf.hasLater(s, tab.url);
  let next;
  if (has) { const x = s.later.find(y => HBShelf.norm(y.url) === HBShelf.norm(tab.url)); next = HBShelf.remove(s, 'later', x.id)?.shelf; }
  else next = HBShelf.addLater(s, { url: tab.url, title: $('#title').value.trim() || tab.title || '' })?.shelf;
  const n = $('#note');
  if (!next) { n.hidden = false; n.textContent = i18nf('稍后读最多 {0} 条，先在主页上删掉一些。', HBShelf.MAX_LATER); return; }
  await chrome.storage.local.set({ shelf: next });
  paintLater(next);
  n.hidden = false; n.textContent = has ? i18n('已从稍后读移除。') : i18n('已加入稍后读：在主页的「继续工作」模块里能看到。');
};
$('#open').onclick = () => { chrome.tabs.create({}); window.close(); };
$('#edit').onclick = () => { chrome.tabs.create({ url: 'index.html#edit' }); window.close(); };
$('#safe').onclick = () => { chrome.tabs.create({ url: 'index.html?safe' }); window.close(); };
