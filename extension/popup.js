/* Homebase 工具栏弹窗：把当前网页加到主页的「快捷方式」，或打开 / 编辑主页 */
const $ = (s) => document.querySelector(s);
const i18n = (s) => (window.HB_I18N && window.HB_I18N[s]) || s;
const i18nf = (s, ...a) => i18n(s).replace(/\{(\d)\}/g, (_, i) => a[i]);
window.hbTranslateDom?.(document.body);
const norm = (u) => { try { const x = new URL(u); x.hash = ''; return x.href.replace(/\/$/, ''); } catch (_) { return u; } };
$('#ver').textContent = 'v' + chrome.runtime.getManifest().version;

let layout = null, tab = null;
// v4 布局是一棵模块树（root.kids…），旧版是 blocks 数组
function allNodes(L) { const out = []; const w = (n) => { out.push(n); (n.kids || []).forEach(w); }; if (L?.root) w(L.root); else (L?.blocks || []).forEach(b => out.push(b)); return out; }
const target = () => allNodes(layout).find(b => b.type === 'shortcuts' && (b.source || 'list') === 'list');
const indexOf = () => (target()?.links || []).findIndex(l => norm(l.url) === norm(tab.url));

function paint() {
  const btn = $('#add'), note = $('#note'), i = indexOf();
  note.hidden = true;
  if (!target()) {
    btn.disabled = true; btn.querySelector('span').textContent = i18n('添加到主页');
    note.hidden = false;
    note.textContent = layout ? i18n('主页上还没有「快捷方式」模块：编辑布局 → 结构 → 添加模块 →「网站图标」。') : i18n('先打开一次新标签页，再来添加。');
    return;
  }
  btn.disabled = false;
  btn.classList.toggle('added', i >= 0);
  btn.querySelector('span').textContent = i >= 0 ? i18n('已在主页 · 点击移除') : i18n('添加到主页');
  btn.querySelector('svg').innerHTML = i >= 0 ? '<path d="m5 12.5 4.5 4.5L19 7"/>' : '<path d="M12 5v14M5 12h14"/>';
}
async function commit() {
  layout.savedAt = Date.now();
  await chrome.storage.local.set({ layout });
  paint();
}

(async () => {
  [{ layout } = {}, [tab] = []] = await Promise.all([
    chrome.storage.local.get('layout'),
    chrome.tabs.query({ active: true, currentWindow: true }),
  ]);
  if (layout?.page?.accent) document.documentElement.style.setProperty('--accent', layout.page.accent);
  if (!tab || !/^https?:/.test(tab.url || '')) { $('#cant').hidden = false; return; }
  const host = new URL(tab.url).hostname.replace(/^www\./, '');
  $('#cur').hidden = false;
  $('#fav').src = `${chrome.runtime.getURL('/_favicon/')}?pageUrl=${encodeURIComponent(tab.url)}&size=32`;
  // 「页面 – 网站名」这类标题，优先取较短的网站名
  const parts = (tab.title || '').split(/ [-–—|·] /).map(x => x.trim()).filter(Boolean);
  const last = parts[parts.length - 1] || '';
  $('#title').value = (parts.length > 1 && last.length <= 16 && !last.includes('@') ? last : parts[0] || host).slice(0, 40);
  $('#host').textContent = host;
  paint();
})();

$('#add').onclick = async () => {
  const b = target(); if (!b) return;
  const i = indexOf();
  if (i >= 0) b.links.splice(i, 1);
  else b.links.push({ title: $('#title').value.trim() || new URL(tab.url).hostname, url: tab.url });
  await commit();
  if (i < 0) { const n = $('#note'); n.hidden = false; n.textContent = i18n('已添加，打开新标签页就能看到。'); }
};
$('#title').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $('#add').click(); } };
$('#title').onchange = async () => {
  const i = indexOf(); if (i < 0) return;
  target().links[i].title = $('#title').value.trim() || target().links[i].title;
  await commit();
};
$('#open').onclick = () => { chrome.tabs.create({}); window.close(); };
$('#edit').onclick = () => { chrome.tabs.create({ url: 'index.html#edit' }); window.close(); };
$('#safe').onclick = () => { chrome.tabs.create({ url: 'index.html?safe' }); window.close(); };
