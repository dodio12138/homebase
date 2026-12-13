#!/usr/bin/env node
/* 生成官方模板目录（HB-038）：extension/catalog/index.json 和每个条目的模板文件。
 *
 *   node scripts/build-catalog.mjs          写入文件
 *   node scripts/build-catalog.mjs --check  只比较，和仓库里的不一样就失败（单元测试也会检查）
 *
 * 来源：core/theme.js 的内置主题、core/recipes.js 的官方主页配方；英文名字和说明取自 i18n-en.js。
 * 结果只和这些数据有关（日期固定写在 UPDATED 里），同样的输入总是生成同样的文件。 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXT = join(ROOT, 'extension');
const require = createRequire(import.meta.url);
const HBTheme = require(join(EXT, 'core/theme.js'));
const HBRecipes = require(join(EXT, 'core/recipes.js'));
const HBTpl = require(join(EXT, 'core/template.js'));

// 目录内容改了就更新这个日期（也是配方里倒计时的起算日，让文件内容固定）
export const UPDATED = '2026-12-13';
const AUTHOR = 'Homebase', LICENSE = 'MIT', VERSION = '1.0.0';

export function generate() {
  const EN = (() => { const w = {}; new Function('window', readFileSync(join(EXT, 'i18n-en.js'), 'utf8'))(w); return w.HB_EN || {}; })();
  const app = JSON.parse(readFileSync(join(EXT, 'manifest.json'), 'utf8')).version;
  const lang = (zh) => ({ zh, en: EN[zh] || zh });
  const files = {}, items = [];
  const put = (path, obj) => {
    const s = JSON.stringify(obj, null, 2) + '\n';
    files[path] = s;
    return { file: path, bytes: Buffer.byteLength(s), sha256: createHash('sha256').update(s).digest('hex') };
  };
  for (const t of HBTheme.BUILTIN) {
    const f = put(`catalog/theme-${t.id}.json`, HBTpl.build('theme', { id: t.id, tokens: t.tokens }, { name: t.name, desc: t.desc, author: AUTHOR, license: LICENSE, appVersion: app }));
    items.push({ id: `theme-${t.id}`, kind: 'theme', name: lang(t.name), desc: lang(t.desc), author: AUTHOR, version: VERSION, license: LICENSE, tags: ['theme'],
      compat: { minApp: app, tpl: 1, data: 1 }, preview: { theme: t.id, modules: ['clock', 'search', 'shortcuts', 'note'] }, ref: { theme: t.id }, ...f });
  }
  for (const r of HBRecipes.LIST) {
    const b = HBRecipes.build(r.id, { now: Date.parse(UPDATED + 'T12:00:00') });
    const theme = HBTheme.BUILTIN.find(t => t.id === r.theme);
    const root = { type: 'box', role: 'root', kids: [{ type: 'box', role: 'main', kids: b.kids.map(([type, p]) => ({ type, ...p })) }] };
    const f = put(`catalog/recipe-${r.id}.json`, HBTpl.build('layout', { page: { ...theme.tokens }, root }, { name: r.name, desc: r.desc, author: AUTHOR, license: LICENSE, appVersion: app }));
    items.push({ id: `recipe-${r.id}`, kind: 'recipe', name: lang(r.name), desc: lang(r.desc), author: AUTHOR, version: VERSION, license: LICENSE, tags: ['recipe', r.id],
      compat: { minApp: app, tpl: 1, data: 4 }, preview: { theme: r.theme, modules: b.kids.map(([type]) => type) }, ref: { recipe: r.id }, ...f });
  }
  files['catalog/index.json'] = JSON.stringify({ app: 'Homebase', kind: 'catalog', v: 1, updated: UPDATED, items }, null, 2) + '\n';
  return files;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const files = generate(), dir = join(EXT, 'catalog');
  const old = (() => { try { return readdirSync(dir).filter(n => n.endsWith('.json')); } catch { return []; } })();
  if (process.argv.includes('--check')) {
    const bad = Object.entries(files).filter(([p, s]) => { try { return readFileSync(join(EXT, p), 'utf8') !== s; } catch { return true; } }).map(([p]) => p);
    const extra = old.map(n => 'catalog/' + n).filter(p => !files[p]);
    if (bad.length || extra.length) { console.error('✗ 模板目录和生成结果不一致：' + [...bad, ...extra.map(p => p + '（多余）')].join('、') + '\n  运行 node scripts/build-catalog.mjs 重新生成'); process.exit(1); }
    console.log(`✓ 模板目录和生成结果一致（${Object.keys(files).length} 个文件）`);
  } else {
    mkdirSync(dir, { recursive: true });
    for (const n of old) if (!files['catalog/' + n]) rmSync(join(dir, n));
    for (const [p, s] of Object.entries(files)) writeFileSync(join(EXT, p), s);
    console.log(`✓ 写入 ${Object.keys(files).length} 个文件到 extension/catalog/`);
  }
}
