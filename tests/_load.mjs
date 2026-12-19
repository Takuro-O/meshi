// 画面（ブラウザ）なしで、js/*.js の計算部分を Node の中で動かすための土台。
// document・localStorage などは最小のダミーに差し替え、現在時刻と乱数は固定できるようにしている。
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const dummyEl = () => new Proxy(function () {}, {
  get: (t, p) => p === 'style' ? {} : p === 'classList' ? { add(){}, remove(){}, toggle(){}, contains(){ return false; } }
    : (p === 'value' || p === 'textContent' || p === 'innerHTML') ? '' : (p === 'children' || p === 'childNodes') ? [] : (() => dummyEl()),
  set: () => true, apply: () => dummyEl(),
});

// files: 読み込む js ファイル（順番どおり）。now: 「いま」の時刻（現地時間の文字列）。storage: 最初から localStorage に入れておく値
export function loadApp({ files = ['data', 'stores', 'gacha', 'util', 'report', 'share', 'sync'], now = '2026-12-15T12:00:00', storage = {} } = {}) {
  const mem = new Map(Object.entries(storage));
  const ctx = {
    localStorage: { getItem: (k) => mem.has(k) ? mem.get(k) : null, setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } },
    document: { getElementById: () => dummyEl(), querySelector: () => dummyEl(), querySelectorAll: () => [], createElement: () => dummyEl(), addEventListener() {}, head: dummyEl(), body: dummyEl(), documentElement: dummyEl(), visibilityState: 'visible' },
    window: { scrollTo() {}, addEventListener() {} },
    navigator: { vibrate() {}, onLine: true },
    location: { search: '', href: 'https://example.test/meshi/', hostname: 'example.test', protocol: 'https:', pathname: '/meshi/' },
    history: { replaceState() {} },
    console, setTimeout, clearTimeout, fetch: () => Promise.reject(new Error('offline in unit test')),
  };
  ctx.window.localStorage = ctx.localStorage;
  vm.createContext(ctx);
  const run = (code, filename = 'inline') => vm.runInContext(code, ctx, { filename });
  // 固定した「いま」。new Date() と Date.now() だけ固定し、new Date(引数) は普通に動く
  run(`(() => { const NOW = new Date(${JSON.stringify(now)}).getTime(); const D = Date;
    globalThis.Date = class extends D { constructor(...a){ if(a.length === 0) super(NOW); else super(...a); } static now(){ return NOW; } }; })();`);
  for (const f of files) run(readFileSync(new URL(`../js/${f}.js`, import.meta.url), 'utf8'), `js/${f}.js`);
  const api = {
    run,
    // 式を評価して、普通のオブジェクトで受け取る（別世界のオブジェクトを比べられるよう JSON を通す）
    call: (expr) => { const s = run(`JSON.stringify((${expr}))`); return s === undefined ? undefined : JSON.parse(s); },
    // アプリの state を丸ごと差し替える（normalizeData は通さない。通したいときは expr 側で呼ぶ）
    setState: (obj) => run(`state = ${JSON.stringify(obj)}`),
    // 乱数を固定（数列を順に返す。使い切ったら最後の値）
    setRandom: (seq) => { ctx.__seq = seq; ctx.__i = 0; run('Math.random = () => __seq[Math.min(__i++, __seq.length - 1)]'); },
    // 再現できる擬似乱数（mulberry32）
    seedRandom: (seed) => run(`(() => { let a = ${seed >>> 0}; Math.random = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; })()`),
    storage: mem,
  };
  return api;
}
