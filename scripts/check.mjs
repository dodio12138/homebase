#!/usr/bin/env node
/* 发布前的静态检查（HB-015）。不需要安装依赖，CI 和本地都用它。
 *
 *   node scripts/check.mjs                 检查源码：Manifest、引用的文件、语法、翻译、权限说明、敏感信息
 *   node scripts/check.mjs --zip FILE      另外检查打好的包：只含应该发布的文件，没有私有配置和敏感信息
 *
 * 有错误时退出码为 1。说明见 docs/RELEASE.md。 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import vm from 'node:vm';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const errors = [], notes = [];
const fail = (where, msg) => errors.push(`${where}: ${msg}`);
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });

/* ---------- 发布规则 ---------- */
// 包里不允许出现的文件：私有配置、签名私钥、打包产物、系统文件、测试和文档
const FORBIDDEN = [/(^|\/)\./, /\.local\.json$/, /\.pem$/, /\.crx$/, /\.zip$/, /\.map$/, /(^|\/)(tests?|docs|scripts|node_modules)\//, /\.(md|mjs|sh|py)$/];
// 包里允许的文件类型
const ALLOWED_EXT = /\.(js|css|html|json|png|svg|ico|webp|woff2?)$/;
// 敏感信息：密钥、令牌、私钥
const SECRETS = [
  ['私钥', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['AWS 访问密钥', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub 令牌', /\bgh[pousr]_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}/],
  ['Google API 密钥', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['OpenAI / Anthropic 密钥', /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{32,}/],
  ['Slack 令牌', /\bxox[abprs]-[A-Za-z0-9-]{10,}/],
  ['带密码的网址', /\b[a-z]+:\/\/[^\s/:@'"]+:[^\s/@'"]+@[a-z0-9.-]+/i],
];
// 个人信息：电子邮件地址、本机用户目录。示例域名和 Git 署名用的地址不算
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const EMAIL_OK = /@(example\.(com|org|net)|[a-z0-9-]+\.example|users\.noreply\.github\.com|anthropic\.com)$/i;
const HOME_PATH = /(?:\/Users\/|\/home\/|C:\\\\?Users\\\\?)(?!runner\b|me\b|you\b|<)[A-Za-z0-9._-]+/g;
// 这些文件可以写本机路径（文档里的示例命令），其余都不行
const HOME_PATH_OK = /^(tests\/lib\/cdp\.mjs)$/;

function scanText(where, text, { personal = true } = {}) {
  for (const [name, re] of SECRETS) if (re.test(text)) fail(where, `疑似${name}`);
  if (!personal) return;
  for (const m of text.match(EMAIL) || []) if (!EMAIL_OK.test(m) && !/\.(png|jpe?g|svg|webp)$/i.test(m)) fail(where, `含有电子邮件地址（${m.replace(/^(.).*@/, '$1…@')}）`);
  if (!HOME_PATH_OK.test(where)) for (const m of text.match(HOME_PATH) || []) fail(where, `含有本机用户目录（${m.split(/[/\\]/).slice(0, 2).join('/')}/…）`);
}

/* ---------- 1. Manifest ---------- */
let manifest = null;
try { manifest = JSON.parse(read('extension/manifest.json')); } catch (e) { fail('manifest.json', `不是有效的 JSON：${e.message}`); }
const locales = {};
if (manifest) {
  const M = 'manifest.json';
  if (manifest.manifest_version !== 3) fail(M, 'manifest_version 必须是 3');
  const v = String(manifest.version || '');
  if (!/^\d+(\.\d+){0,3}$/.test(v) || v.split('.').some(n => +n > 65535 || (n.length > 1 && n[0] === '0'))) fail(M, `版本号「${v}」不符合 Chrome 的格式（1 到 4 段 0–65535 的数字，不能有前导 0）`);
  // 引用的文件都要存在
  const refs = [
    ...Object.values(manifest.icons || {}), ...Object.values(manifest.action?.default_icon || {}),
    manifest.action?.default_popup, manifest.chrome_url_overrides?.newtab, manifest.options_page, manifest.background?.service_worker,
  ].filter(Boolean);
  for (const r of refs) if (!existsSync(join(EXT, r))) fail(M, `引用的文件不存在：${r}`);
  // 图标的实际尺寸和声明的一致
  for (const [size, file] of [...Object.entries(manifest.icons || {}), ...Object.entries(manifest.action?.default_icon || {})]) {
    try {
      const b = readFileSync(join(EXT, file));
      if (b.readUInt32BE(0) !== 0x89504e47) { fail(M, `${file} 不是 PNG`); continue; }
      const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
      if (w !== +size || h !== +size) fail(M, `${file} 声明 ${size}×${size}，实际 ${w}×${h}`);
    } catch (_) {}
  }
  // 本地化：默认语言存在，每个 __MSG_x__ 在每种语言里都有
  const ld = join(EXT, '_locales');
  if (manifest.default_locale && !existsSync(join(ld, manifest.default_locale, 'messages.json'))) fail(M, `默认语言 ${manifest.default_locale} 没有 messages.json`);
  for (const lang of existsSync(ld) ? readdirSync(ld) : []) {
    try { locales[lang] = JSON.parse(readFileSync(join(ld, lang, 'messages.json'), 'utf8')); } catch (e) { fail(`_locales/${lang}`, `messages.json 无效：${e.message}`); }
  }
  const msgKeys = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map(m => m[1]);
  for (const [lang, msgs] of Object.entries(locales)) for (const k of msgKeys) if (!msgs[k]?.message) fail(`_locales/${lang}`, `缺少 ${k}`);
  // 商店限制：名称 75 字、简介 132 字
  for (const [lang, msgs] of Object.entries(locales)) {
    if ((msgs.extName?.message || '').length > 75) fail(`_locales/${lang}`, '扩展名称超过 75 个字符');
    if ((msgs.extDesc?.message || '').length > 132) fail(`_locales/${lang}`, `简介 ${msgs.extDesc.message.length} 个字符，商店上限 132`);
  }
  // 不放宽内容安全策略，不加载远程代码
  const csp = JSON.stringify(manifest.content_security_policy || '');
  if (/unsafe-eval|unsafe-inline|https?:/.test(csp)) fail(M, 'content_security_policy 放宽了脚本来源');
  if (manifest.externally_connectable || manifest.web_accessible_resources) notes.push('Manifest 有 externally_connectable / web_accessible_resources，发布前确认确实需要');
  // 代码里请求的权限（permissions: ['x']、模块设置的 perm: 'x'）都要写进 manifest，否则 Chrome 会直接拒绝（HB-033）
  const declared = new Set([...(manifest.permissions || []), ...(manifest.optional_permissions || [])]);
  for (const f of readdirSync(join(ROOT, 'extension')).filter(f => f.endsWith('.js'))) {
    const src = read('extension/' + f);
    for (const m of src.matchAll(/permissions:\s*\[([^\]]*)\]|\bperm:\s*'([a-zA-Z]+)'/g)) {
      const names = m[2] ? [m[2]] : [...m[1].matchAll(/'([a-zA-Z]+)'/g)].map(x => x[1]);
      for (const p of names) if (!declared.has(p)) fail(`extension/${f}`, `请求了 manifest 里没有的权限 ${p}`);
    }
  }
  // 每个权限都要在 docs/PERMISSIONS.md 里有说明（用反引号写出名称或主机）
  const doc = read('docs/PERMISSIONS.md');
  const documented = (s) => doc.includes('`' + s + '`');
  for (const p of [...(manifest.permissions || []), ...(manifest.optional_permissions || [])]) if (!documented(p)) fail('docs/PERMISSIONS.md', `没有说明权限 ${p}`);
  for (const h of [...(manifest.host_permissions || []), ...(manifest.optional_host_permissions || [])]) {
    const host = h.replace(/^\*?:?\w*:\/\//, '').replace(/\/.*$/, '');
    if (!documented(h) && !documented(host)) fail('docs/PERMISSIONS.md', `没有说明主机权限 ${h}`);
  }
}

/* ---------- 1b. 商店材料和说明一致（HB-010） ---------- */
if (manifest && existsSync(join(ROOT, 'store/listing.md'))) {
  const L = read('store/listing.md'), S = 'store/listing.md';
  // 商店显示的简介就是扩展自己的 extDesc：listing 里引用的两句要和它逐字一致
  const quoted = [...(L.split('## Short description')[1] || '').split('\n## ')[0].matchAll(/^> (.+)$/gm)].map(m => m[1].trim());
  for (const [lang, msgs] of Object.entries(locales)) {
    const d = msgs.extDesc?.message;
    if (d && !quoted.includes(d)) fail(S, `简介和 _locales/${lang} 的 extDesc 不一致`);
  }
  // 每个权限在商店的「权限理由」里都有说明
  for (const p of [...(manifest.permissions || []), ...(manifest.optional_permissions || [])]) if (!L.includes('`' + p + '`')) fail(S, `权限理由里没有 ${p}`);
  if ((manifest.optional_host_permissions || []).length && !L.includes('Optional host permissions')) fail(S, '权限理由里没有可选的主机权限');
  // 隐私声明中英两版都在
  const P = existsSync(join(ROOT, 'PRIVACY.md')) ? read('PRIVACY.md') : '';
  if (!/^# Privacy Policy/m.test(P) || !/^# 隐私政策/m.test(P)) fail('PRIVACY.md', '隐私声明要有英文和中文两版');
  // 截图：商店要求 1280×800 或 640×400；两种语言都要有
  const shots = existsSync(join(ROOT, 'store/screenshots')) ? readdirSync(join(ROOT, 'store/screenshots')).filter(f => f.endsWith('.png')) : [];
  for (const lang of ['en', 'zh']) if (!shots.some(f => f.startsWith(lang + '-'))) fail('store/screenshots', `没有 ${lang} 的截图`);
  if (shots.length > 5 * 2) fail('store/screenshots', `${shots.length} 张截图，商店每种语言最多 5 张`);
  for (const f of shots) {
    const b = readFileSync(join(ROOT, 'store/screenshots', f));
    const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
    if (!((w === 1280 && h === 800) || (w === 640 && h === 400))) fail(`store/screenshots/${f}`, `${w}×${h}，商店要求 1280×800 或 640×400`);
  }
  // 商店图标：128×128（四周透明边距由 store/shots.mjs 生成，这里只查尺寸）
  const ic = join(ROOT, 'store/icon-128.png');
  if (!existsSync(ic)) fail('store/icon-128.png', '没有商店图标');
  else { const b = readFileSync(ic); if (b.readUInt32BE(16) !== 128 || b.readUInt32BE(20) !== 128) fail('store/icon-128.png', '商店图标要求 128×128'); }
}

/* ---------- 1c. 官方模板目录和生成结果一致、只有 JSON（HB-038） ---------- */
if (existsSync(join(ROOT, 'scripts/build-catalog.mjs'))) {
  try { execFileSync(process.execPath, [join(ROOT, 'scripts/build-catalog.mjs'), '--check'], { stdio: 'pipe' }); }
  catch (e) { fail('extension/catalog', (String(e.stderr || e.message).trim().split('\n')[0] || '和生成结果不一致').replace(/^✗ /, '')); }
  const cd = join(EXT, 'catalog');
  if (existsSync(cd)) for (const n of readdirSync(cd)) if (!/\.json$/.test(n)) fail('extension/catalog/' + n, '模板目录里只能放 JSON 数据文件');
}

/* ---------- 2. 页面引用的脚本和样式、远程代码 ---------- */
const extFiles = git('ls-files', '-z', 'extension').split('\0').filter(Boolean).map(f => f.slice('extension/'.length));
for (const html of extFiles.filter(f => f.endsWith('.html'))) {
  const src = readFileSync(join(EXT, html), 'utf8');
  for (const m of src.matchAll(/<(?:script[^>]*\ssrc|link[^>]*\shref)="([^"]+)"/g)) {
    const u = m[1];
    if (/^(https?:)?\/\//.test(u)) fail(html, `加载远程资源 ${u}（扩展不能运行远程代码）`);
    else if (!existsSync(join(EXT, dirname(html), u))) fail(html, `引用的文件不存在：${u}`);
  }
  if (/<script(?![^>]*\ssrc=)[^>]*>\s*\S/.test(src)) fail(html, '有内联脚本（Manifest V3 的内容安全策略会拦截）');
}
for (const js of extFiles.filter(f => f.endsWith('.js'))) {
  const src = readFileSync(join(EXT, js), 'utf8');
  try { new vm.Script(src, { filename: js }); } catch (e) { fail(js, `语法错误：${e.message}`); }
  if (/\beval\s*\(|\bnew\s+Function\s*\(|\bimportScripts\s*\(|\bimport\s*\(\s*['"`]https?:/.test(src)) fail(js, '用了 eval / new Function / 远程导入');
}

/* ---------- 3. 界面文字都有英文 ---------- */
{
  const ctx = { window: {} }; vm.createContext(ctx);
  try { vm.runInContext(read('extension/i18n-en.js'), ctx); } catch (e) { fail('i18n-en.js', e.message); }
  const en = ctx.window.HB_EN || {};
  const missing = new Set();
  for (const f of ['app.js', 'popup.js']) {
    if (!existsSync(join(EXT, f))) continue;
    for (const m of readFileSync(join(EXT, f), 'utf8').matchAll(/\bi18nf?\('((?:[^'\\]|\\.)*)'/g)) {
      const k = vm.runInNewContext(`'${m[1]}'`);
      if (!(k in en)) missing.add(`${f}：${k.slice(0, 40)}`);
    }
  }
  for (const f of extFiles.filter(f => f.endsWith('.html'))) {
    const html = readFileSync(join(EXT, f), 'utf8');
    for (const m of html.matchAll(/(?:title|placeholder|aria-label)="([^"]*[\u4e00-\u9fa5][^"]*)"/g)) if (!(m[1] in en)) missing.add(`${f}：${m[1]}`);
    // 标签之间的文字（hbTranslateDom 按去掉首尾空白后的整段文字翻译；HB-029 起也查，以前只查属性）
    if (!/hbTranslateDom|i18n\.js/.test(html)) continue;
    for (const m of html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').matchAll(/>([^<]*[\u4e00-\u9fa5][^<]*)</g)) { const t = m[1].trim(); if (t && !(t in en)) missing.add(`${f}：${t.slice(0, 40)}`); }
  }
  for (const k of missing) fail('i18n-en.js', `没有英文：${k}`);
}

/* ---------- 4. 仓库里的敏感信息和不该提交的文件 ---------- */
const tracked = git('ls-files', '-z').split('\0').filter(Boolean);
for (const f of tracked) {
  if (/(^|\/)\.env(\.|$)|\.pem$|\.crx$|\.zip$|\.local\.json$|\.p12$|id_rsa/.test(f)) fail(f, '这类文件不应提交到仓库');
  const p = join(ROOT, f);
  if (!existsSync(p) || statSync(p).size > 2e6) continue;
  const buf = readFileSync(p);
  if (buf.includes(0)) continue; // 二进制
  // 测试数据和截图里的假数据只查密钥，不查邮件地址
  scanText(f, buf.toString('utf8'), { personal: !/^tests\/fixtures\//.test(f) });
}
// extension/ 里没提交的文件不会进包（package.sh 只打包已跟踪的文件），提醒一下以免漏掉
const untracked = git('ls-files', '--others', '--exclude-standard', '-z', 'extension').split('\0').filter(Boolean);
for (const f of untracked) notes.push(`${f} 还没加入 git，不会被打包`);

/* ---------- 5. 本机私有导入文件的内容没有混进发布的文件 ---------- */
const privatePath = join(EXT, 'import.local.json');
let privateUrls = [];
if (existsSync(privatePath)) {
  try {
    const shipped = new Set(extFiles.flatMap(f => /\.(js|html|css|json)$/.test(f) ? [readFileSync(join(EXT, f), 'utf8')] : []));
    const all = [...shipped].join('\n');
    privateUrls = [...new Set(readFileSync(privatePath, 'utf8').match(/https?:\/\/[^\s"'\\]+/g) || [])]
      // 只看带路径或查询的网址：裸域名（比如 https://github.com/）在默认布局里本来就有
      .filter(u => /^https?:\/\/[^/]+\/[^\s]+/.test(u));
    const leaked = privateUrls.filter(u => all.includes(u));
    if (leaked.length) fail('extension/', `有 ${leaked.length} 个网址和 import.local.json 里的一样，确认没有把个人书签写进代码`);
  } catch (e) { fail('import.local.json', `读不了：${e.message}`); }
}

/* ---------- 6. 打好的包 ---------- */
const zi = process.argv.indexOf('--zip');
if (zi > 0) {
  const zipPath = process.argv[zi + 1];
  const entries = readZip(readFileSync(zipPath));
  const Z = relative(ROOT, zipPath) || zipPath;
  const names = entries.map(e => e.name).filter(n => !n.endsWith('/'));
  if (!names.includes('manifest.json')) fail(Z, '根目录没有 manifest.json');
  for (const n of names) {
    if (FORBIDDEN.some(re => re.test(n))) fail(Z, `不应发布的文件：${n}`);
    else if (!ALLOWED_EXT.test(n)) fail(Z, `不认识的文件类型：${n}`);
    else if (!extFiles.includes(n)) fail(Z, `${n} 不是仓库里跟踪的文件`);
  }
  for (const f of extFiles) if (!names.includes(f)) fail(Z, `缺少 ${f}`);
  const zm = entries.find(e => e.name === 'manifest.json');
  if (zm && manifest && JSON.parse(zm.text()).version !== manifest.version) fail(Z, '包里的版本号和 extension/manifest.json 不一致');
  for (const e of entries) {
    if (!/\.(js|css|html|json)$/.test(e.name)) continue;
    const t = e.text();
    scanText(`${Z}:${e.name}`, t);
    const leaked = privateUrls.filter(u => t.includes(u));
    if (leaked.length) fail(`${Z}:${e.name}`, `含有 import.local.json 里的 ${leaked.length} 个网址`);
  }
  notes.push(`${Z}：${names.length} 个文件，${(statSync(zipPath).size / 1024).toFixed(0)} KB`);
}

/* ---------- 结果 ---------- */
for (const n of notes) console.log('· ' + n);
if (errors.length) {
  console.log(`\n✗ ${errors.length} 个问题：`);
  for (const e of errors) console.log('  - ' + e);
  process.exit(1);
}
console.log(`✓ 发布检查通过（Manifest v${manifest?.version}，${extFiles.length} 个扩展文件，${tracked.length} 个仓库文件）`);

/* 读 zip：只依赖 Node 自带的 zlib，支持 store / deflate */
function readZip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('不是有效的 zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out = [];
  for (let i = 0; i < count; i++) {
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
    const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + csize);
    out.push({ name, text: () => (method === 8 ? inflateRawSync(raw) : raw).toString('utf8') });
    p += 46 + nlen + xlen + clen;
  }
  return out;
}
