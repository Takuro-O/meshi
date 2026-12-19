// meshi sync API (Cloudflare Workers + D1)
// POST /auth/google  { credential }            -> { token, user }
// GET  /data         (Bearer)                  -> { data, version }
// PUT  /data         (Bearer) { data, baseVersion } -> { version } | 409 { data, version }
// POST /billing/checkout (Bearer) { plan:'monthly'|'yearly' } -> { url }
// POST /billing/portal   (Bearer)                       -> { url }
// GET  /billing/status   (Bearer)                       -> { enabled, slotsEnabled, extraSlots, pro, status, cancelAtPeriodEnd, periodEnd }
// POST /billing/slots-checkout (Bearer) { units:1|3|5 } -> { url }   （登録枠 +10件×units の買い切り）
// POST /stripe/webhook   (Stripe signature)
// POST /event        { name, did }              -> 204   （匿名の利用統計。お店・位置・メールは受け取らない）
// POST /nearby       (Bearer) { lat, lng, keyword? }   -> { places, remaining } | 429 { error:'limit' } | 503 { error:'not_configured' }

const MAX_BODY = 1024 * 1024; // 1MB
const SESSION_DAYS = 30;

const enc = new TextEncoder();
const b64uToBytes = (s) => {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};
const bytesToB64u = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const h = { 'Vary': 'Origin' };
  if (origin && allowed.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
    h['Access-Control-Allow-Methods'] = 'GET, PUT, POST, OPTIONS';
    h['Access-Control-Max-Age'] = '86400';
  }
  return h;
}

const json = (obj, status, cors) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...cors } });

// ---- Google ID token verification (RS256 via JWKS) ----
async function verifyGoogleIdToken(idToken, env) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('bad token');
  const header = JSON.parse(new TextDecoder().decode(b64uToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64uToBytes(parts[1])));
  if (header.alg !== 'RS256') throw new Error('bad alg');

  const jwksRes = await fetch('https://www.googleapis.com/oauth2/v3/certs', { cf: { cacheTtl: 3600, cacheEverything: true } });
  const jwks = await jwksRes.json();
  const jwk = (jwks.keys || []).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('unknown key');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64uToBytes(parts[2]), enc.encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('bad signature');

  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== env.GOOGLE_CLIENT_ID) throw new Error('bad aud');
  if (payload.iss !== 'https://accounts.google.com' && payload.iss !== 'accounts.google.com') throw new Error('bad iss');
  if (!payload.exp || payload.exp < now) throw new Error('expired');
  if (!payload.sub) throw new Error('no sub');
  return payload;
}

// ---- Own session token (HMAC-SHA256) ----
async function hmacKey(env) {
  return crypto.subtle.importKey('raw', enc.encode(env.SESSION_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
async function signSession(sub, env) {
  const body = bytesToB64u(enc.encode(JSON.stringify({ sub, exp: Math.floor(Date.now() / 1000) + SESSION_DAYS * 86400 })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(body));
  return body + '.' + bytesToB64u(sig);
}
async function verifySession(token, env) {
  const [body, sig] = (token || '').split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), b64uToBytes(sig), enc.encode(body));
  if (!ok) return null;
  const p = JSON.parse(new TextDecoder().decode(b64uToBytes(body)));
  if (!p.exp || p.exp < Math.floor(Date.now() / 1000)) return null;
  return p.sub;
}

// ---- 近くのお店検索（Google Places API (New) Nearby Search） ----
const NEARBY_RADIUS_M = 1000;
const NEARBY_MIN_RATING = 3.5;
const NEARBY_MIN_REVIEWS = 30;
const GENRE_BY_TYPE = {
  ramen_restaurant: 'ラーメン', sushi_restaurant: '寿司', japanese_restaurant: '和食',
  chinese_restaurant: '中華', italian_restaurant: 'イタリアン', cafe: 'カフェ', coffee_shop: 'カフェ',
  hamburger_restaurant: 'ハンバーガー', barbecue_restaurant: '焼肉', korean_restaurant: '焼肉',
  indian_restaurant: 'カレー', steak_house: '洋食', french_restaurant: '洋食',
};
function genreOf(place) {
  const types = [place.primaryType, ...(place.types || [])];
  for (const t of types) if (GENRE_BY_TYPE[t]) return GENRE_BY_TYPE[t];
  return 'その他';
}
const monthKey = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 7); // JSTの年月

const GLOBAL_SUB = '__global__';
async function bumpQuota(env, sub, m, limit) {
  await env.DB.prepare('INSERT OR IGNORE INTO nearby_usage (sub, month, count) VALUES (?, ?, 0)').bind(sub, m).run();
  const r = await env.DB.prepare('UPDATE nearby_usage SET count = count + 1 WHERE sub = ? AND month = ? AND count < ?').bind(sub, m, limit).run();
  return r.meta.changes === 1;
}
// 全員の合計（Googleの無料枠を超えないための上限）→ 1人あたりの順に確認する
async function useNearbyQuota(env, sub) {
  const limit = Number(env.NEARBY_MONTHLY_LIMIT) || 15;
  const globalLimit = Number(env.NEARBY_GLOBAL_LIMIT) || 900;
  const m = monthKey();
  if (!(await bumpQuota(env, GLOBAL_SUB, m, globalLimit))) return { ok: false, reason: 'busy', limit, month: m, count: 0 };
  if (!(await bumpQuota(env, sub, m, limit))) {
    await refundNearbyQuota(env, GLOBAL_SUB, m);
    return { ok: false, reason: 'limit', limit, month: m, count: limit };
  }
  const row = await env.DB.prepare('SELECT count FROM nearby_usage WHERE sub = ? AND month = ?').bind(sub, m).first();
  return { ok: true, limit, month: m, count: row ? row.count : 0 };
}
async function refundNearbyQuota(env, sub, month) {
  await env.DB.prepare('UPDATE nearby_usage SET count = MAX(0, count - 1) WHERE sub = ? AND month = ?').bind(sub, month).run();
}

// 飲食店として扱う primaryType（ホテル・スーパー等が館内レストラン経由で混ざるのを除く）
const FOOD_PRIMARY_RE = /(restaurant|cafe|coffee|bar|pub|izakaya|bakery|food|steak|ramen|sushi|noodle|diner|bistro|brewery|dessert|ice_cream|sweet)/i;
const isFoodPlace = (p) => !p.primaryType || FOOD_PRIMARY_RE.test(p.primaryType);
const KEYWORD_MAX = 30;
const PLACES_FIELDS = 'places.id,places.displayName,places.primaryType,places.types,places.formattedAddress,places.rating,places.userRatingCount,places.currentOpeningHours.openNow';

function shapePlaces(places) {
  return (places || [])
    .filter(isFoodPlace)
    .filter((p) => (p.rating || 0) >= NEARBY_MIN_RATING && (p.userRatingCount || 0) >= NEARBY_MIN_REVIEWS)
    .map((p) => ({
      id: p.id,
      name: (p.displayName && p.displayName.text) || '',
      genre: genreOf(p),
      address: p.formattedAddress || '',
      rating: p.rating,
      reviews: p.userRatingCount,
      openNow: p.currentOpeningHours ? !!p.currentOpeningHours.openNow : null,
    }))
    .filter((p) => p.name);
}

// keyword なし: Nearby Search（人気順） / keyword あり: Text Search（約1km四方に限定）
async function searchNearby(env, lat, lng, keyword) {
  let url, payload;
  if (keyword) {
    const dLat = NEARBY_RADIUS_M / 111320;
    const dLng = NEARBY_RADIUS_M / (111320 * Math.max(0.1, Math.cos((lat * Math.PI) / 180)));
    url = 'https://places.googleapis.com/v1/places:searchText';
    payload = {
      textQuery: keyword,
      pageSize: 20,
      languageCode: 'ja',
      regionCode: 'JP',
      locationRestriction: { rectangle: {
        low: { latitude: Math.max(-90, lat - dLat), longitude: Math.max(-180, lng - dLng) },
        high: { latitude: Math.min(90, lat + dLat), longitude: Math.min(180, lng + dLng) },
      } },
    };
  } else {
    url = 'https://places.googleapis.com/v1/places:searchNearby';
    payload = {
      includedTypes: ['restaurant', 'cafe', 'bar'],
      maxResultCount: 20,
      rankPreference: 'POPULARITY',
      languageCode: 'ja',
      regionCode: 'JP',
      locationRestriction: { circle: { center: { latitude: lat, longitude: lng }, radius: NEARBY_RADIUS_M } },
    };
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': env.GOOGLE_MAPS_KEY, 'X-Goog-FieldMask': PLACES_FIELDS },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error('places ' + res.status);
  return shapePlaces((await res.json()).places);
}

// ---- Stripe（定期課金） ----
const PRO_STATUSES = ['active', 'trialing', 'past_due'];   // past_due は再決済の猶予中
const isProStatus = (s) => PRO_STATUSES.includes(s);

async function stripeFetch(env, method, path, params) {
  const res = await fetch('https://api.stripe.com' + path, {
    method,
    headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: method === 'GET' ? undefined : new URLSearchParams(params || {}).toString(),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error('stripe ' + res.status);
  return body;
}

const hexToBytes = (hex) => {
  if (!/^[0-9a-f]+$/i.test(hex) || hex.length % 2) return null;
  return Uint8Array.from(hex.match(/../g).map((h) => parseInt(h, 16)));
};
// Stripe-Signature: t=...,v1=...[,v1=...]
async function verifyStripeSignature(rawBody, header, secret, nowSec) {
  const parts = String(header || '').split(',').map((kv) => kv.split('='));
  const t = (parts.find((p) => p[0] === 't') || [])[1];
  const sigs = parts.filter((p) => p[0] === 'v1').map((p) => p[1]);
  if (!t || !sigs.length || !/^\d+$/.test(t)) return false;
  if (Math.abs(nowSec - Number(t)) > 300) return false;   // 5分より古い/新しい通知は受けない
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  for (const sig of sigs) {
    const bytes = hexToBytes(sig);
    if (bytes && (await crypto.subtle.verify('HMAC', key, bytes, enc.encode(t + '.' + rawBody)))) return true;
  }
  return false;
}

async function getSubscriptionRow(env, sub) {
  return env.DB.prepare('SELECT * FROM subscriptions WHERE sub = ?').bind(sub).first();
}

// ---- 登録枠の買い切り（10件=100円、数量はアプリ側で決めて固定） ----
const SLOT_PACK_SIZE = 10;
// 購入できる組み合わせ：パック数(10件単位) → 税込の円。50件だけ割引。サーバー側で固定し、金額の改ざんを防ぐ
const SLOT_PACKS = { 1: 100, 3: 300, 5: 400 };
const PRO_BONUS_SLOTS = 10;   // Pro契約中は登録枠 +10件（解約すると枠は戻るが、登録済みの店はそのまま使える）
const slotYen = (units) => (Number.isInteger(units) ? SLOT_PACKS[units] : undefined);
async function applySlotPurchase(env, session) {
  const md = session.metadata || {};
  if (md.kind !== 'slots' || session.payment_status !== 'paid') return;
  const sub = session.client_reference_id || md.sub;
  const units = Number(md.units);
  if (!sub || slotYen(units) === undefined) return;
  if (session.amount_total !== slotYen(units) || session.currency !== 'jpy') return;   // 金額が合わないものは加算しない
  const user = await env.DB.prepare('SELECT sub FROM users WHERE sub = ?').bind(sub).first();
  if (!user) return;
  // session.id が主キー＝同じ通知が何度届いても1回しか加算されない
  await env.DB.prepare('INSERT OR IGNORE INTO slot_purchases (session_id, sub, units, created_at) VALUES (?, ?, ?, ?)')
    .bind(session.id, sub, units, new Date().toISOString()).run();
}
async function getExtraSlots(env, sub) {
  const r = await env.DB.prepare('SELECT COALESCE(SUM(units), 0) AS u FROM slot_purchases WHERE sub = ? AND refunded = 0').bind(sub).first();
  return (r ? r.u : 0) * SLOT_PACK_SIZE;
}

// イベントから「誰が・どの契約が・いまの状態」を取り出して保存する（順序が前後しても壊れない作り）
async function applyStripeEvent(env, event) {
  const obj = event.data && event.data.object;
  if (!obj) return;
  let sub, customer, subscriptionId, status, cancel = null, periodEnd = null;
  const isCheckout = event.type === 'checkout.session.completed';
  if (isCheckout && obj.mode === 'payment') return applySlotPurchase(env, obj);
  if (isCheckout) {
    if (obj.mode !== 'subscription') return;
    sub = obj.client_reference_id; customer = obj.customer; subscriptionId = obj.subscription;
    status = obj.payment_status === 'paid' ? 'active' : 'incomplete';
  } else if (event.type.startsWith('customer.subscription.')) {
    sub = obj.metadata && obj.metadata.sub; customer = obj.customer; subscriptionId = obj.id; status = obj.status;
    cancel = obj.cancel_at_period_end ? 1 : 0;
    periodEnd = obj.current_period_end ?? (obj.items && obj.items.data && obj.items.data[0] && obj.items.data[0].current_period_end) ?? null;
    if (!sub && customer) {
      const r = await env.DB.prepare('SELECT sub FROM subscriptions WHERE customer_id = ?').bind(customer).first();
      sub = r && r.sub;
    }
  } else return;
  if (!sub || !subscriptionId) return;

  const cur = await getSubscriptionRow(env, sub);
  if (cur && event.created < (cur.last_event_at || 0)) return;   // 古い通知は無視
  // 別の（古い）契約の通知で、いまの契約を上書きしない。新しく有効になった契約は引き継ぐ。
  if (!isCheckout && cur && cur.subscription_id && cur.subscription_id !== subscriptionId && !isProStatus(status)) return;

  const now = new Date().toISOString();
  await env.DB.prepare(
    `INSERT INTO subscriptions (sub, customer_id, subscription_id, status, cancel_at_period_end, current_period_end, last_event_at, updated_at)
     VALUES (?, ?, ?, ?, COALESCE(?, 0), ?, ?, ?)
     ON CONFLICT(sub) DO UPDATE SET
       customer_id = COALESCE(excluded.customer_id, subscriptions.customer_id),
       subscription_id = excluded.subscription_id,
       status = excluded.status,
       cancel_at_period_end = COALESCE(?, CASE WHEN excluded.subscription_id = subscriptions.subscription_id THEN subscriptions.cancel_at_period_end ELSE 0 END),
       current_period_end = COALESCE(excluded.current_period_end, CASE WHEN excluded.subscription_id = subscriptions.subscription_id THEN subscriptions.current_period_end ELSE NULL END),
       last_event_at = excluded.last_event_at,
       updated_at = excluded.updated_at`
  ).bind(sub, customer || null, subscriptionId, status, cancel, periodEnd, event.created || 0, now, cancel).run();
}

// Pro の価格はサーバーで固定し、決済のたびに price_data で渡す（Stripe 側に価格を事前作成しなくてよい）
const PRO_PLANS = { monthly: { yen: 200, interval: 'month' }, yearly: { yen: 1980, interval: 'year' } };

// ---- 匿名の利用統計 ----
// 保存するのは「日ごと・イベント名ごとの回数」と「その日に使った端末の数」だけ。
// 端末の識別子は、その日限りの値に変換して数える（日をまたいで同じ端末を追跡しない）。
const EVENT_NAMES = new Set([
  'app_open', 'spin', 'reroll', 'visit', 'store_add', 'nearby_open', 'nearby_search', 'nearby_add', 'route_click', 'share_result',
  'scene_set', 'tab_stores', 'tab_log', 'tab_settings', 'report_open', 'report_save', 'backup_export', 'backup_import',
  'feedback_open', 'login_success', 'slots_open', 'checkout_pro', 'checkout_slots',
]);
const ACTIVE_CAP = 20000; // 1日に数える端末数の上限（大量の偽データでデータベースを膨らませない）
const jstDay = (offsetDays = 0) => new Date(Date.now() + 9 * 3600e3 + offsetDays * 86400e3).toISOString().slice(0, 10);
async function sha256hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function recordEvent(env, name, did) {
  const day = jstDay();
  await env.DB.prepare('INSERT INTO event_counts (day, name, count) VALUES (?, ?, 1) ON CONFLICT(day, name) DO UPDATE SET count = count + 1').bind(day, name).run();
  if (!did) return;
  const cur = await env.DB.prepare("SELECT count FROM event_counts WHERE day = ? AND name = '_active'").bind(day).first();
  if (cur && cur.count >= ACTIVE_CAP) return;
  const h = (await sha256hex(did + '|' + day + '|' + env.SESSION_SECRET)).slice(0, 32);
  const r = await env.DB.prepare('INSERT OR IGNORE INTO active_devices (day, h) VALUES (?, ?)').bind(day, h).run();
  if (r.meta.changes === 1) {
    await env.DB.prepare("INSERT INTO event_counts (day, name, count) VALUES (?, '_active', 1) ON CONFLICT(day, name) DO UPDATE SET count = count + 1").bind(day).run();
  }
  if (Math.random() < 0.02) await env.DB.prepare('DELETE FROM active_devices WHERE day < ?').bind(jstDay(-35)).run();
}

async function readJson(request) {
  const text = await request.text();
  if (text.length > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 });
  return JSON.parse(text);
}

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const url = new URL(request.url);

    try {
      if (url.pathname === '/auth/google' && request.method === 'POST') {
        const { credential } = await readJson(request);
        let payload;
        try { payload = await verifyGoogleIdToken(String(credential || ''), env); }
        catch { return json({ error: 'invalid_credential' }, 401, cors); }
        const now = new Date().toISOString();
        await env.DB.prepare(
          `INSERT INTO users (sub, email, name, data, version, updated_at) VALUES (?, ?, ?, NULL, 0, ?)
           ON CONFLICT(sub) DO UPDATE SET email = excluded.email, name = excluded.name`
        ).bind(payload.sub, payload.email || null, payload.name || null, now).run();
        const token = await signSession(payload.sub, env);
        return json({ token, user: { email: payload.email || '', name: payload.name || '' } }, 200, cors);
      }

      if (url.pathname === '/data') {
        const auth = request.headers.get('Authorization') || '';
        const sub = await verifySession(auth.replace(/^Bearer\s+/i, ''), env);
        if (!sub) return json({ error: 'unauthorized' }, 401, cors);

        if (request.method === 'GET') {
          const row = await env.DB.prepare('SELECT data, version FROM users WHERE sub = ?').bind(sub).first();
          if (!row) return json({ error: 'unauthorized' }, 401, cors);
          return json({ data: row.data ? JSON.parse(row.data) : null, version: row.version }, 200, cors);
        }

        if (request.method === 'PUT') {
          const { data, baseVersion } = await readJson(request);
          if (typeof data !== 'object' || data === null || !Number.isInteger(baseVersion)) {
            return json({ error: 'bad_request' }, 400, cors);
          }
          const res = await env.DB.prepare(
            `UPDATE users SET data = ?, version = version + 1, updated_at = ? WHERE sub = ? AND version = ?`
          ).bind(JSON.stringify(data), new Date().toISOString(), sub, baseVersion).run();
          if (res.meta.changes === 1) return json({ version: baseVersion + 1 }, 200, cors);
          const row = await env.DB.prepare('SELECT data, version FROM users WHERE sub = ?').bind(sub).first();
          return json({ error: 'conflict', data: row && row.data ? JSON.parse(row.data) : null, version: row ? row.version : 0 }, 409, cors);
        }
      }

      if (url.pathname === '/event' && request.method === 'POST') {
        const raw = await request.text();
        if (raw.length > 512) return json({ error: 'too_large' }, 413, cors);
        let b;
        try { b = JSON.parse(raw); } catch { return json({ error: 'bad_request' }, 400, cors); }
        if (!b || typeof b.name !== 'string' || !EVENT_NAMES.has(b.name)) return json({ error: 'bad_request' }, 400, cors);
        const did = typeof b.did === 'string' && /^[0-9a-f]{8,64}$/.test(b.did) ? b.did : '';
        try { await recordEvent(env, b.name, did); } catch { /* 統計の失敗はアプリに影響させない */ }
        return new Response(null, { status: 204, headers: cors });
      }

      if (url.pathname === '/stripe/webhook' && request.method === 'POST') {
        if (!env.STRIPE_WEBHOOK_SECRET) return json({ error: 'not_configured' }, 503, cors);
        const raw = await request.text();
        if (raw.length > MAX_BODY) return json({ error: 'too_large' }, 413, cors);
        const ok = await verifyStripeSignature(raw, request.headers.get('Stripe-Signature'), env.STRIPE_WEBHOOK_SECRET, Math.floor(Date.now() / 1000));
        if (!ok) return json({ error: 'bad_signature' }, 400, cors);
        let event;
        try { event = JSON.parse(raw); } catch { return json({ error: 'bad_request' }, 400, cors); }
        await applyStripeEvent(env, event);
        return json({ received: true }, 200, cors);
      }

      if (url.pathname.startsWith('/billing/')) {
        const auth = request.headers.get('Authorization') || '';
        const sub = await verifySession(auth.replace(/^Bearer\s+/i, ''), env);
        if (!sub) return json({ error: 'unauthorized' }, 401, cors);
        const enabled = !!env.STRIPE_SECRET_KEY;
        const slotsEnabled = !!env.STRIPE_SECRET_KEY;
        const row = await getSubscriptionRow(env, sub);

        if (url.pathname === '/billing/slots-checkout' && request.method === 'POST') {
          if (!slotsEnabled) return json({ error: 'not_configured' }, 503, cors);
          const { units } = await readJson(request);
          if (slotYen(units) === undefined) return json({ error: 'bad_request' }, 400, cors);
          const appUrl = env.APP_URL || 'https://takuro-o.github.io/meshi/';
          const user = await env.DB.prepare('SELECT email FROM users WHERE sub = ?').bind(sub).first();
          const params = {
            mode: 'payment',
            'line_items[0][price_data][currency]': 'jpy',
            'line_items[0][price_data][unit_amount]': String(slotYen(units)),
            'line_items[0][price_data][product_data][name]': '今日のメシくじ 登録枠 +' + units * SLOT_PACK_SIZE + '件',
            'line_items[0][quantity]': '1',
            client_reference_id: sub,
            'metadata[kind]': 'slots',
            'metadata[sub]': sub,
            'metadata[units]': String(units),
            success_url: appUrl + '?billing=slots_success',
            cancel_url: appUrl + '?billing=cancel',
            locale: 'ja',
          };
          if (row && row.customer_id) params.customer = row.customer_id;
          else if (user && user.email) params.customer_email = user.email;
          try {
            const session = await stripeFetch(env, 'POST', '/v1/checkout/sessions', params);
            return json({ url: session.url }, 200, cors);
          } catch { return json({ error: 'upstream' }, 502, cors); }
        }

        if (url.pathname === '/billing/status' && request.method === 'GET') {
          return json({
            enabled,
            slotsEnabled,
            extraSlots: (await getExtraSlots(env, sub)) + (row && isProStatus(row.status) ? PRO_BONUS_SLOTS : 0),
            pro: !!(row && isProStatus(row.status)),
            status: row ? row.status : null,
            cancelAtPeriodEnd: !!(row && row.cancel_at_period_end),
            periodEnd: row && row.current_period_end ? row.current_period_end : null,
          }, 200, cors);
        }
        if (!enabled) return json({ error: 'not_configured' }, 503, cors);
        const appUrl = env.APP_URL || 'https://takuro-o.github.io/meshi/';

        if (url.pathname === '/billing/checkout' && request.method === 'POST') {
          const { plan } = await readJson(request);
          const planDef = Object.prototype.hasOwnProperty.call(PRO_PLANS, plan) ? PRO_PLANS[plan] : null;
          if (!planDef) return json({ error: 'bad_request' }, 400, cors);
          if (row && isProStatus(row.status)) return json({ error: 'already_pro' }, 409, cors);
          const user = await env.DB.prepare('SELECT email FROM users WHERE sub = ?').bind(sub).first();
          const params = {
            mode: 'subscription',
            'line_items[0][price_data][currency]': 'jpy',
            'line_items[0][price_data][unit_amount]': String(planDef.yen),
            'line_items[0][price_data][recurring][interval]': planDef.interval,
            'line_items[0][price_data][product_data][name]': '今日のメシくじ Pro',
            'line_items[0][quantity]': '1',
            client_reference_id: sub,
            'subscription_data[metadata][sub]': sub,
            success_url: appUrl + '?billing=success',
            cancel_url: appUrl + '?billing=cancel',
            locale: 'ja',
          };
          if (row && row.customer_id) params.customer = row.customer_id;
          else if (user && user.email) params.customer_email = user.email;
          try {
            const session = await stripeFetch(env, 'POST', '/v1/checkout/sessions', params);
            return json({ url: session.url }, 200, cors);
          } catch { return json({ error: 'upstream' }, 502, cors); }
        }

        if (url.pathname === '/billing/portal' && request.method === 'POST') {
          if (!row || !row.customer_id) return json({ error: 'no_customer' }, 404, cors);
          try {
            const session = await stripeFetch(env, 'POST', '/v1/billing_portal/sessions', { customer: row.customer_id, return_url: appUrl });
            return json({ url: session.url }, 200, cors);
          } catch { return json({ error: 'upstream' }, 502, cors); }
        }
      }

      if (url.pathname === '/nearby' && request.method === 'POST') {
        const auth = request.headers.get('Authorization') || '';
        const sub = await verifySession(auth.replace(/^Bearer\s+/i, ''), env);
        if (!sub) return json({ error: 'unauthorized' }, 401, cors);
        if (!env.GOOGLE_MAPS_KEY) return json({ error: 'not_configured' }, 503, cors);
        const { lat, lng, keyword: rawKeyword } = await readJson(request);
        if (typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) {
          return json({ error: 'bad_request' }, 400, cors);
        }
        if (rawKeyword != null && typeof rawKeyword !== 'string') return json({ error: 'bad_request' }, 400, cors);
        const keyword = (rawKeyword || '').replace(/\s+/g, ' ').trim().slice(0, KEYWORD_MAX);
        const q = await useNearbyQuota(env, sub);
        if (!q.ok) return json({ error: q.reason, limit: q.limit, remaining: 0 }, 429, cors);
        try {
          const places = await searchNearby(env, lat, lng, keyword);
          return json({ places, remaining: Math.max(0, q.limit - q.count) }, 200, cors);
        } catch {
          await refundNearbyQuota(env, sub, q.month);
          await refundNearbyQuota(env, GLOBAL_SUB, q.month);
          return json({ error: 'upstream' }, 502, cors);
        }
      }

      return json({ error: 'not_found' }, 404, cors);
    } catch (e) {
      const status = e && e.status ? e.status : 400;
      return json({ error: status === 413 ? 'too_large' : 'bad_request' }, status, cors);
    }
  },
};
