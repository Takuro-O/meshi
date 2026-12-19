// Service Worker のテスト: ローカルサーバー（localhost）で実際に登録して確かめる
import { chromium } from '/opt/npm-tools/node_modules/playwright/index.mjs';
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
const root = process.cwd();
const MIME = { '.html':'text/html; charset=utf-8', '.js':'text/javascript', '.png':'image/png', '.webmanifest':'application/manifest+json' };
let version = 1;
const hits = []; // サーバーに来たリクエスト
function makeServer(port){
  return http.createServer((req, res) => {
    hits.push(port + req.url);
    let p = req.url.split('?')[0]; if(p === '/') p = '/index.html';
    const f = join(root, p);
    if(!existsSync(f) || p.includes('..')){ res.writeHead(404); res.end('nf'); return; }
    let body = readFileSync(f);
    if(p === '/index.html') body = Buffer.from(body.toString('utf8').replace('<title>今日のメシくじ</title>', `<title>VER${version}</title>`));
    res.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'max-age=600' }); // GitHub Pages と同じく10分キャッシュ
    res.end(body);
  });
}
const main = makeServer('A'), other = makeServer('B');
await new Promise(r => main.listen(0, 'localhost', r)); await new Promise(r => other.listen(0, 'localhost', r));
const PA = main.address().port, PB = other.address().port;
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
const b = await chromium.launch(); const ctx = await b.newContext(); const pg = await ctx.newPage();
pg.on('pageerror', e => console.log('pageerror', e.message));
await pg.goto(`http://localhost:${PA}/`);
await pg.evaluate(() => navigator.serviceWorker.ready);
await pg.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 5000 }).catch(() => {});
ck('SW registered and controlling', await pg.evaluate(() => !!navigator.serviceWorker.controller));
ck('title v1', (await pg.title()) === 'VER1');
ck('precached core files', await pg.evaluate(async () => { const c = await caches.open('meshi-v1'); const ks = (await c.keys()).map(r => new URL(r.url).pathname); return ['/index.html','/style.css','/js/data.js','/js/account.js','/manifest.webmanifest','/icons/icon-192.png'].every(x => ks.includes(x)); }));

// 別ドメインへの通信には関与しない（保存もしない）
await pg.evaluate(async (u) => { try { await fetch(u, { mode: 'no-cors' }); } catch(e){} }, `http://localhost:${PB}/api-like`);
ck('cross-origin request reached server untouched', hits.includes('B/api-like'));
ck('cross-origin not cached', await pg.evaluate(async () => { const c = await caches.open('meshi-v1'); return !(await c.keys()).some(r => new URL(r.url).port && r.url.includes('api-like')); }));

// 更新を出したら、10分キャッシュがあっても次の読み込みで最新になる
version = 2;
await pg.reload();
ck('title v2 right after update (HTTP cache bypassed)', (await pg.title()) === 'VER2');

// オフライン（サーバー停止）でも起動し、最後に取れた版（v2）が出る
main.closeAllConnections(); await new Promise(r => main.close(r));
const t0 = Date.now(); await pg.reload({ waitUntil: 'domcontentloaded' });
ck('offline reload shows cached v2', (await pg.title()) === 'VER2');
ck('offline reload quick (no long hang)', Date.now() - t0 < 6000);
ck('offline: app UI rendered', await pg.evaluate(() => document.body.innerText.length > 50));

// 古いキャッシュ名は掃除される（新しい版のSWが activate すると meshi-v1 以外を消す）
ck('only current caches remain (app + fonts)', await pg.evaluate(async () => (await caches.keys()).every(k => k === 'meshi-v1' || k === 'meshi-fonts-v1')));
await b.close(); other.close();
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
