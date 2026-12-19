// メシくじ Service Worker
// 方針: 自分のサイトのファイルは「通信できれば必ず最新を取り、だめなときだけ保存分を使う」（network-first）。
// そのため、更新を出しても古い画面が残り続けない。API・Google・Stripe など別ドメインの通信には関与しない。
// 例外は Google Fonts（フォントのCSSとファイル）だけ。2回目以降とオフラインでも同じフォントで出すため、別の入れ物に保存する。
const CACHE = 'meshi-v1';
const FONT_CACHE = 'meshi-fonts-v1';
const FONT_CSS_HOST = 'fonts.googleapis.com';
const FONT_FILE_HOST = 'fonts.gstatic.com';
const PRECACHE = ['./', 'index.html', 'style.css', 'js/data.js', 'js/stores.js', 'js/gacha.js', 'js/visit.js', 'js/util.js', 'js/render.js', 'js/report.js', 'js/share.js', 'js/ui.js', 'js/settings.js', 'js/nearby.js', 'js/sync.js', 'js/billing.js', 'js/account.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png'];
const NETWORK_TIMEOUT_MS = 4000; // 電波が悪いとき、これ以上待たず保存分を出す

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((c) => Promise.allSettled(PRECACHE.map((u) => c.add(new Request(u, { cache: 'reload' })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('meshi-') && k !== CACHE && k !== FONT_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const net = fetch(request, { cache: 'no-cache' }).then((res) => {
    if (res && res.ok && res.type === 'basic') cache.put(request, res.clone());
    return res;
  });
  net.catch(() => {}); // タイムアウト後に失敗しても未処理エラーにしない
  try {
    return await Promise.race([
      net,
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NETWORK_TIMEOUT_MS)),
    ]);
  } catch (e) {
    const hit = (await cache.match(request, { ignoreSearch: true }))
      || (request.mode === 'navigate' ? (await cache.match('index.html')) || (await cache.match('./')) : null);
    if (hit) return hit;
    return net; // 保存分がなければ、通信の結果（失敗ならそのままエラー）を待つ
  }
}

// フォントのファイルは URL ごとに中身が固定なので、保存分があればそれを使う（無ければ取って保存）。
async function fontFile(request) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res && res.ok) cache.put(request, res.clone());
  return res;
}
// フォントのCSSは、保存分をすぐ返しつつ、裏で最新を取りに行く（無ければ取って保存）。
async function fontCss(request) {
  const cache = await caches.open(FONT_CACHE);
  const hit = await cache.match(request.url);
  const net = fetch(new Request(request.url, { mode: 'cors', credentials: 'omit' })).then((res) => {
    if (res && res.ok) cache.put(request.url, res.clone());
    return res;
  });
  net.catch(() => {});
  return hit || net;
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.protocol === 'https:' && url.hostname === FONT_CSS_HOST) { event.respondWith(fontCss(req)); return; }
  if (url.protocol === 'https:' && url.hostname === FONT_FILE_HOST) { event.respondWith(fontFile(req)); return; }
  if (url.origin !== self.location.origin) return; // 他ドメイン（API・Google・Stripe）は素通し
  event.respondWith(networkFirst(req));
});
