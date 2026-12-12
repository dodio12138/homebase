// 打开一个 Homebase 页面：注入初始数据和探针，等第一次完整渲染完成。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { TESTS } from './server.mjs';
import { toJson } from './json.mjs';

const PROBE = readFileSync(join(TESTS, 'harness', 'probe.js'), 'utf8') + '\n' + readFileSync(join(TESTS, 'harness', 'a11y.js'), 'utf8');

const day = (i) => new Date(Date.UTC(2026, 11, 11 + i)).toISOString().slice(0, 10);
const FEED = (name) => `<?xml version="1.0"?><rss version="2.0"><channel><title>${name}</title>` +
  [1, 2, 3, 4, 5].map(i => `<item><title>${name} 第 ${i} 条</title><link>https://feeds.example.com/${name}/${i}</link><pubDate>Thu, 10 Dec 2026 0${i}:00:00 GMT</pubDate></item>`).join('') + '</channel></rss>';

/* 外部请求的固定假数据（不访问真实网络） */
export function fakeNet(url) {
  if (url.includes('geocoding-api.open-meteo.com')) return { type: 'application/json', body: JSON.stringify({ results: [{ name: 'Testville', country: 'Nowhere', population: 100000, latitude: 10, longitude: 20 }] }) };
  if (url.includes('api.open-meteo.com')) return { type: 'application/json', body: JSON.stringify({
    current: { temperature_2m: 12.5, apparent_temperature: 11, relative_humidity_2m: 60, weather_code: 2, wind_speed_10m: 8, is_day: 1 },
    daily: { time: [0, 1, 2, 3, 4, 5, 6].map(day), weather_code: [2, 3, 61, 0, 1, 2, 3], temperature_2m_max: [14, 13, 12, 15, 16, 14, 13], temperature_2m_min: [6, 5, 4, 7, 8, 6, 5] } }) };
  const m = url.match(/^https:\/\/feeds\.example\.com\/(\w+)\.xml/);
  if (m) return { type: 'application/rss+xml', body: FEED(m[1]) };
  return null;
}

/* context：在已有页面的上下文里再开一个标签页（共用存储；这时 seed 不起作用，存储里已经有数据了） */
/* path：打开的页面，默认 index.html；比如 'index.html?safe' 打开安全模式 */
export async function openHomebase(browser, origin, { seed = {}, network = 'online', page: reuse = null, context = null, timeout = 20000, path = 'index.html' } = {}) {
  const p = reuse || await browser.newPage({ context });
  p.network = network;
  p.fakes = fakeNet;
  if (!reuse) await p.addInit(`window.__HB_SEED = JSON.parse(${JSON.stringify(toJson(seed))});\n${PROBE}`);
  const t0 = Date.now();
  if (reuse) await p.reload(); else await p.goto(`${origin}/ext/${path}`);
  const ready = await p.eval(`__hbWaitReady(${timeout})`, { timeout: timeout + 5000 });
  return { page: p, ready, wall: Date.now() - t0 };
}
