#!/usr/bin/env node
/* 生成 Chrome 应用商店的截图和商店图标（HB-010）：store/screenshots/{en,zh}-{dash,edit,tabs}.png（1280×800）、store/icon-128.png。
 *
 *   node store/shots.mjs
 *
 * 用的是测试环境（tests/lib）：打开真实的 extension/index.html，chrome.* 接口换成模拟的。
 * 书签、待办、新闻都是这里写死的示例数据，不读取本机的书签和 import.local.json。
 * 网站图标：真实的 Chrome 从本机的图标缓存读，这里事先从 Google 的图标服务下载好（只发送 github.com 这类公开网站的域名），
 * 页面请求时直接回复；下载失败的显示字母图标，和真实 Chrome 缓存里没有图标时一样。 */
import { writeFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from '../tests/lib/cdp.mjs';
import { startServer } from '../tests/lib/server.mjs';
import { openHomebase, fakeNet } from '../tests/lib/hb.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'screenshots');
const SCENES = (process.env.SCENES || 'dash,edit,tabs,palette,theme').split(',');
const LANGS = ['en', 'zh'];

/* ---------- 示例数据 ---------- */
const SITES = {
  'https://github.com/': 'GitHub', 'https://www.youtube.com/': 'YouTube', 'https://www.wikipedia.org/': 'Wikipedia',
  'https://www.figma.com/': 'Figma', 'https://www.notion.so/': 'Notion', 'https://open.spotify.com/': 'Spotify',
  'https://www.reddit.com/': 'Reddit', 'https://maps.google.com/': 'Maps',
};
const FOLDERS = {
  en: [['Work', ['https://mail.google.com/', 'https://calendar.google.com/', 'https://www.notion.so/']], ['Dev', ['https://github.com/', 'https://developer.mozilla.org/', 'https://stackoverflow.com/']],
    ['Design', ['https://www.figma.com/', 'https://dribbble.com/']], ['Reading', ['https://www.wikipedia.org/', 'https://medium.com/']], ['Travel', ['https://www.booking.com/', 'https://maps.google.com/']], ['Shopping', ['https://www.amazon.com/']]],
  zh: [['工作', ['https://mail.google.com/', 'https://calendar.google.com/', 'https://www.notion.so/']], ['开发', ['https://github.com/', 'https://developer.mozilla.org/', 'https://stackoverflow.com/']],
    ['设计', ['https://www.figma.com/', 'https://dribbble.com/']], ['阅读', ['https://www.wikipedia.org/', 'https://medium.com/']], ['旅行', ['https://www.booking.com/', 'https://maps.google.com/']], ['购物', ['https://www.amazon.com/']]],
};
const NEWS = {
  en: ['A practical guide to planning a calm, productive week', 'Ten small habits that make remote work easier', 'How city parks are changing the way people commute',
    'The surprising history of the humble bookmark', 'Weekend recipes that take less than 30 minutes', 'What makes a good desk setup, according to designers'],
  zh: ['如何安排一个从容又高效的一周', '让远程办公更轻松的十个小习惯', '城市公园如何改变人们的通勤方式', '书签这个小工具的有趣历史', '三十分钟以内就能做好的周末菜谱', '设计师眼中好用的桌面布置'],
};
const FEED_URL = (lang) => `https://news.example.com/${lang}.xml`;
const feedXml = (lang) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${lang === 'zh' ? '示例新闻' : 'Example News'}</title>` +
  NEWS[lang].map((t, i) => `<item><title>${t}</title><link>https://news.example.com/${lang}/${i + 1}</link><pubDate>${new Date(Date.now() - [2, 4, 7, 10, 20, 30][i] * 3600e3).toUTCString()}</pubDate></item>`).join('') + '</channel></rss>';

function bookmarks(lang) {
  let id = 5000;
  const L = (url) => ({ id: String(id++), title: new URL(url).hostname.replace(/^www\./, ''), url });
  return { id: '0', title: '', children: [
    { id: '1', title: lang === 'zh' ? '书签栏' : 'Bookmarks bar', children: FOLDERS[lang].map(([t, us]) => ({ id: String(id++), title: t, children: us.map(L) })) },
    { id: '2', title: lang === 'zh' ? '其他书签' : 'Other bookmarks', children: [] },
  ] };
}

/* 在页面里执行：用 app.js 自己的函数搭出示例布局（和用户在编辑器里搭的一样） */
const BUILD = (lang, scene, feed, sites) => `(async () => {
  const zh = ${JSON.stringify(lang)} === 'zh', scene = ${JSON.stringify(scene)}, feed = ${JSON.stringify(feed)};
  const links = Object.entries(${JSON.stringify(sites)}).map(([url, title]) => ({ title, url }));
  // 网站图标：真实的 Chrome 从自己的图标缓存（/_favicon/）读；测试环境没有这个缓存，换成一个由脚本回复的地址
  const getURL = chrome.runtime.getURL;
  chrome.runtime.getURL = (p) => String(p).replace(/^[/]/, '').startsWith('_favicon/') ? 'https://favicon-cache.example/' : getURL(p);
  root = defaultTree(); // 用当前语言重新生成默认布局（第一次启动时还是中文）
  iconMemo.clear(); iconStore = {}; // 第一次启动时还没有图标，扩展记下了「没有图标」，清掉
  const main = findRole('main');
  Object.assign(page, { mode: 'tint', tint: '#199da9', accent: '#199da9' });
  if (scene === 'tabs') {
    Object.assign(page, { mode: 'dark', bgType: 'gradient', bgColor: '#1d2b3a', bgColor2: '#3a2148', bgAngle: 135, accent: '#7cc4ff', glass: true });
    const grid = { disp: 'grid', cols: 12, gap: 20, cgap: 20, items: 'start', stack: true };
    const tb = mk('tabs', { look: 'line', kids: [
      box(zh ? '常用' : 'Favorites', grid, [
        P('shortcuts', { links, style: 'circle', iconSize: 44, tileW: 92, cols: 4, width: 7, boxed: true, align: 'center' }),
        P('todo', { width: 5, boxed: true, title: zh ? '待办' : 'To-do', items: (zh ? ['回复邮件', '整理周报', '订机票'] : ['Reply to emails', 'Weekly report', 'Book flights']).map((t, i) => ({ id: 'td' + i, text: t, done: i === 0 })) }),
      ]),
      box(zh ? '新闻' : 'News', grid, [P('rss', { feeds: feed, width: 12, boxed: true, title: '', count: 6 })]),
      box(zh ? '灵感' : 'Ideas', grid, [P('quote', { size: 22 })]),
    ] }, { span: 12 });
    main.kids = [P('clock', { size: 80, mt: 10 }), P('search', { maxWidth: 600 }), tb];
  } else {
    main.lay.maxW = '1040px';
    main.kids = [
      P('text', { text: zh ? '晚上好，今天也辛苦了' : 'Good evening', size: 30, weight: 600, align: 'left', width: 7, mt: 8 }),
      P('worldclock', { zones: zh ? '伦敦 = Europe/London\\n纽约 = America/New_York\\n东京 = Asia/Tokyo' : 'London = Europe/London\\nNew York = America/New_York\\nTokyo = Asia/Tokyo', width: 5, align: 'right' }),
      P('search', { maxWidth: 1000 }),
      P('shortcuts', { links, width: 8, boxed: true, align: 'left', title: zh ? '快捷方式' : 'Shortcuts', style: 'card', iconSize: 40, tileW: 86, cols: 0 }),
      P('calendar', { events: zh ? '12-24 平安夜\\n12-25 圣诞节\\n12-31 跨年' : "12-24 Christmas Eve\\n12-25 Christmas\\n12-31 New Year's Eve", upcoming: 2, width: 4, boxed: true }),
      P('rss', { feeds: feed, width: 8, boxed: true, title: zh ? '新闻' : 'News', count: 4 }),
      P('focus', { width: 4, boxed: true, size: 18, focus: { date: todayKey(), text: zh ? '写完季度总结' : 'Finish the quarterly review', done: false } }),
    ];
    main.kids.find(k => k.type === 'calendar').lay.rspan = 2;
  }
  save(); flushSave(); await render();
  await new Promise(r => setTimeout(r, 1500));
  if (scene === 'palette') { openPalette(); await new Promise(r => setTimeout(r, 300)); const i = document.querySelector('.pal-in'); i.value = ''; i.dispatchEvent(new Event('input')); await new Promise(r => setTimeout(r, 500)); }
  if (scene === 'theme') { setEditing(true); await new Promise(r => setTimeout(r, 300)); tab = 'page'; renderSide(); await new Promise(r => setTimeout(r, 800)); await render(); await new Promise(r => setTimeout(r, 2000)); }
  if (scene === 'edit') { setEditing(true); await new Promise(r => setTimeout(r, 300)); select(main.id); await new Promise(r => setTimeout(r, 600)); }
  document.activeElement?.blur?.();
  // 截图里不要出现测试环境的提示
  document.querySelectorAll('.toast').forEach(t => t.remove());
})()`;

/* ---------- 网站图标：先从 Google 的图标服务下载好，页面请求时直接回复 ---------- */
async function loadIcons(urls) {
  const icons = {};
  await Promise.all([...new Set(urls.map(u => new URL(u).hostname))].map(async (host) => {
    try {
      const r = await fetch(`https://www.google.com/s2/favicons?sz=128&domain=${encodeURIComponent(host)}`, { signal: AbortSignal.timeout(8000) });
      if (r.ok) icons[host] = Buffer.from(await r.arrayBuffer());
    } catch (_) {}
  }));
  return icons;
}

const allUrls = [...Object.keys(SITES), ...Object.values(FOLDERS).flatMap(fs => fs.flatMap(([, us]) => us)), 'https://www.google.com/', 'https://images.google.com/'];
const icons = await loadIcons(allUrls);
console.log(`网站图标：${Object.keys(icons).length} / ${new Set(allUrls.map(u => new URL(u).hostname)).size} 个下载成功`);

mkdirSync(OUT, { recursive: true });
const srv = await startServer();
const b = await launch();
try {
  for (const lang of LANGS) for (const scene of SCENES) {
    const feed = FEED_URL(lang);
    const seed = { bookmarks: bookmarks(lang), granted: [new URL(feed).origin + '/*'] };
    const { page } = await openHomebase(b, srv.origin, { seed });
    // 界面语言存在布局里（page.lang），启动时以它为准：先写进布局，再刷新
    await page.eval(`(() => { page.lang = ${JSON.stringify(lang)}; localStorage.setItem('hbLang', page.lang); save(); flushSave(); })()`);
    await new Promise(r => setTimeout(r, 300));
    await openHomebase(b, srv.origin, { page });
    page.fakes = (url) => {
      if (url === feed) return { type: 'application/rss+xml', body: feedXml(lang) };
      if (url.startsWith('https://favicon-cache.example/')) {
        let host = ''; try { host = new URL(new URL(url).searchParams.get('pageUrl')).hostname; } catch (_) {}
        const ic = icons[host]; return ic ? { type: 'image/png', body: ic } : { status: 404, body: '' };
      }
      return fakeNet(url);
    };
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await page.send('Emulation.setScrollbarsHidden', { hidden: true });
    await page.eval(BUILD(lang, scene, feed, SITES), { timeout: 20000 });
    if (page.errors.length) throw new Error(`${lang}-${scene} 页面出错：${page.errors.join('; ')}`);
    const shot = await page.send('Page.captureScreenshot', { format: 'png' });
    const file = join(OUT, `${lang}-${scene}.png`);
    writeFileSync(file, Buffer.from(shot.data, 'base64'));
    console.log('✓', file.slice(file.indexOf('store/')));
    await page.close();
  }
  // 商店图标：128×128，图案 96×96，四周 16 px 透明（商店的要求；扩展自己的 icon128.png 图案几乎铺满，在 4–123 px）
  const p = await b.newPage();
  await p.goto(srv.origin + '/ext/icons/icon128.png');
  const url = await p.eval(`(async () => {
    const img = new Image(); img.src = location.href; await img.decode();
    const c = document.createElement('canvas'); c.width = c.height = 128;
    const x = c.getContext('2d'); x.imageSmoothingQuality = 'high';
    const k = 96 / 120; x.drawImage(img, 16 - 4 * k, 16 - 4 * k, 128 * k, 128 * k);
    return c.toDataURL('image/png');
  })()`);
  writeFileSync(join(OUT, '..', 'icon-128.png'), Buffer.from(url.split(',')[1], 'base64'));
  console.log('✓ store/icon-128.png');
  // 宣传图块（商店要求 JPEG 或不带透明层的 24 位 PNG）：小的 440×280 必填，大的 1400×560 可选。用上面拍好的英文截图和扩展图标
  const b64 = (f) => 'data:image/png;base64,' + readFileSync(f).toString('base64');
  const icon = b64(join(OUT, '..', '..', 'extension', 'icons', 'icon128.png'));
  const shotA = b64(join(OUT, 'en-dash.png')), shotB = b64(join(OUT, 'en-tabs.png'));
  const TILE = (w, h) => `<!doctype html><meta charset="utf-8"><style>
    *{margin:0;box-sizing:border-box} html,body{width:${w}px;height:${h}px;overflow:hidden}
    body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;color:#fff;background:linear-gradient(135deg,#1aa3ae 0%,#127c86 55%,#0b5b63 100%);position:relative}
    .t{position:absolute;left:${w > 600 ? 90 : 28}px;top:${w > 600 ? 120 : 34}px;width:${w > 600 ? 600 : 230}px}
    .brand{display:flex;align-items:center;gap:${w > 600 ? 20 : 12}px}
    .brand img{width:${w > 600 ? 84 : 48}px;height:${w > 600 ? 84 : 48}px;border-radius:${w > 600 ? 20 : 12}px;background:#fff;padding:${w > 600 ? 8 : 5}px;box-shadow:0 6px 18px rgba(0,0,0,.18)}
    h1{font-size:${w > 600 ? 64 : 34}px;font-weight:700;letter-spacing:-.02em}
    p{margin-top:${w > 600 ? 26 : 16}px;font-size:${w > 600 ? 28 : 17}px;line-height:1.3;font-weight:500;opacity:.97}
    ul{margin-top:28px;padding:0;list-style:none;font-size:22px;line-height:1.75;opacity:.92} li:before{content:"✓  "}
    .s{position:absolute;border-radius:${w > 600 ? 14 : 8}px;box-shadow:0 18px 50px rgba(0,0,0,.35);border:${w > 600 ? 3 : 2}px solid rgba(255,255,255,.55)}
  </style><div class="t"><div class="brand"><img src="${icon}"><h1>Homebase</h1></div>
    <p>${w > 600 ? 'A new tab page you build and style yourself' : 'Build your own new tab page'}</p>
    ${w > 600 ? '<ul><li>Drag modules into rows, columns and grids</li><li>Themes, colors and workspaces</li><li>No account, no tracking</li></ul>' : ''}</div>
    ${w > 600 ? `<img class="s" src="${shotB}" style="width:600px;left:700px;top:200px;transform:rotate(-3deg)"><img class="s" src="${shotA}" style="width:640px;left:740px;top:60px">`
      : `<img class="s" src="${shotA}" style="width:300px;left:250px;top:120px">`}`;
  for (const [w, h, name] of [[440, 280, 'promo-small-440x280.png'], [1400, 560, 'promo-marquee-1400x560.png']]) {
    const q = await b.newPage();
    await q.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
    await q.eval(`(async () => { document.open(); document.write(${JSON.stringify(TILE(w, h))}); document.close(); await Promise.all([...document.images].map(i => i.decode())); await document.fonts.ready; })()`);
    const shot = await q.send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } });
    writeFileSync(join(OUT, '..', name), Buffer.from(shot.data, 'base64'));
    console.log('✓ store/' + name);
    await q.close();
  }
  await p.close();
} finally { await b.close(); srv.close(); }
