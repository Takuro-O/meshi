// メシくじ Service Worker
// 方針: 自分のサイトのファイルは「通信できれば必ず最新を取り、だめなときだけ保存分を使う」（network-first）。
// そのため、更新を出しても古い画面が残り続けない。API・Google・Stripe など別ドメインの通信には一切関与しない。
const CACHE = 'meshi-v1';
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
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('meshi-') && k !== CACHE).map((k) => caches.delete(k))))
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

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 他ドメイン（API・Google・Stripe）は素通し
  event.respondWith(networkFirst(req));
});
