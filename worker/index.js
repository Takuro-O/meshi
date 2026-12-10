// meshi sync API (Cloudflare Workers + D1)
// POST /auth/google  { credential }            -> { token, user }
// GET  /data         (Bearer)                  -> { data, version }
// PUT  /data         (Bearer) { data, baseVersion } -> { version } | 409 { data, version }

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

      return json({ error: 'not_found' }, 404, cors);
    } catch (e) {
      const status = e && e.status ? e.status : 400;
      return json({ error: status === 413 ? 'too_large' : 'bad_request' }, status, cors);
    }
  },
};
