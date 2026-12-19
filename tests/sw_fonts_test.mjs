// sw.js のフォント保存の動きを、偽の caches / fetch で確かめる（実際の Google には接続しない）
import fs from 'fs'; import vm from 'vm';
let pass = 0, fail = 0; const ck = (n, c) => { c ? pass++ : fail++; console.log(c ? 'PASS' : 'FAIL', n); };
function makeEnv() {
  const stores = {}; const listeners = {}; const calls = []; let online = true, status = 200;
  const keyOf = (r) => typeof r === 'string' ? r : r.url;
  const caches = {
    async open(n) { const m = stores[n] ||= new Map(); return { async match(r) { const v = m.get(keyOf(r)); return v ? v.clone() : undefined; }, async put(r, v) { m.set(keyOf(r), v); }, async add() {}, async keys() { return [...m.keys()].map(u => new Request(u)); } }; },
    async keys() { return Object.keys(stores); }, async delete(n) { delete stores[n]; return true; },
  };
  const fetchFn = async (r) => { const req = r instanceof Request ? r : new Request(r); calls.push({ url: req.url, mode: req.mode }); if (!online) throw new TypeError('offline'); return new Response('body:' + req.url, { status }); };
  const self = { location: new URL('https://takuro-o.github.io/meshi/sw.js'), addEventListener: (t, f) => (listeners[t] ||= []).push(f), skipWaiting() {}, clients: { claim() {} } };
  vm.runInNewContext(fs.readFileSync('sw.js', 'utf8'), { self, caches, fetch: fetchFn, Request, Response, URL, Promise, setTimeout, console });
  const fire = async (url, init = {}) => { let p = null; const req = new Request(url, init); listeners.fetch[0]({ request: req, respondWith: (x) => { p = x; } }); return p === null ? null : await p; };
  return { fire, stores, calls, listeners, caches, setOnline: (v) => (online = v), setStatus: (v) => (status = v) };
}
const CSS = 'https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic&display=swap', FILE = 'https://fonts.gstatic.com/s/zenmarugothic/v1/a.woff2';
let e = makeEnv();
ck('フォントCSS: 初回は通信して保存', (await (await e.fire(CSS)).text()).startsWith('body:') && e.stores['meshi-fonts-v1'].has(CSS));
ck('フォントCSS: 通信は CORS で取る（保存できる形）', e.calls[0].mode === 'cors');
e.setOnline(false);
ck('フォントCSS: オフラインでも保存分が出る', (await (await e.fire(CSS)).text()).startsWith('body:'));
e = makeEnv();
await e.fire(FILE); const n = e.calls.length; await e.fire(FILE);
ck('フォントファイル: 2回目は通信しない', e.calls.length === n && e.stores['meshi-fonts-v1'].has(FILE));
e.setOnline(false);
ck('フォントファイル: オフラインでも保存分が出る', (await (await e.fire(FILE)).text()).startsWith('body:'));
e = makeEnv(); e.setOnline(false);
let failed = false; try { await e.fire(FILE); } catch { failed = true; }
ck('保存分もなくオフラインなら、通常どおり失敗（握りつぶさない）', failed);
e = makeEnv();
ck('他ドメイン（API・Google・Stripe）には関与しない', (await e.fire('https://meshi-api.takstore.workers.dev/nearby')) === null && (await e.fire('https://accounts.google.com/gsi/client')) === null && (await e.fire('https://evil.example/fonts.gstatic.com/a')) === null);
ck('http のフォントURLは対象外', (await e.fire('http://fonts.gstatic.com/a.woff2')) === null);
ck('POST は対象外', (await e.fire(FILE, { method: 'POST' })) === null);
e = makeEnv(); e.setStatus(404); await e.fire(FILE); await e.fire(CSS);
ck('取得失敗(404)は保存しない', !e.stores['meshi-fonts-v1'] || e.stores['meshi-fonts-v1'].size === 0);
// 古い入れ物の掃除で、フォント用の入れ物を消さない
e = makeEnv(); await e.caches.open('meshi-v0'); await e.caches.open('meshi-fonts-v1'); await e.caches.open('meshi-v1');
await new Promise(r => { e.listeners.activate[0]({ waitUntil: (p) => p.then(r) }); });
const left = Object.keys(e.stores);
ck('activate: 古い meshi-v0 は消す', !left.includes('meshi-v0'));
ck('activate: フォント用の入れ物は残す', left.includes('meshi-fonts-v1') && left.includes('meshi-v1'));
console.log(`${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
