// Armstrong on Cloudflare: serves the app (static files) and a small API over one D1 database.
//
// Data model: one row per saved document. Ids are dates (YYYY-MM-DD, one workout day each) or "profile"
// (body weight and energy settings). Each write gets a new "rev" number, so a device asks only for what changed since its last
// sync. That keeps D1 reads and writes small: a sync with nothing new reads about one row.
//
// Login: one passcode, stored as the Cloudflare secret PASSCODE (never in this repo). A correct passcode
// sets a signed cookie that lasts 400 days on that device. Changing the passcode signs every device out.
// Wrong tries are limited per network address and overall.

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PROFILE_FIELDS = ['bodyLb', 'rmr', 'rmrDate', 'rmrLb', 'moveKcal', 'targetKcal'];
const COOKIE = '__Host-armstrong';
const SESSION_DAYS = 400;
const PULL_LIMIT = 200;
const MAX_BODY = 1_000_000;
const MAX_DOC = 200_000;
const MAX_DOCS_PER_PUSH = 100;
// Wrong passcode limits: per address, then for everyone (existing signed-in devices are never affected).
const IP_TRIES = 5;
const IP_WINDOW_MS = 15 * 60 * 1000;
const ALL_TRIES = 20;
const ALL_WINDOW_MS = 60 * 60 * 1000;

const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS docs (id TEXT PRIMARY KEY, data TEXT NOT NULL, updated_at INTEGER NOT NULL, rev INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS docs_rev ON docs (rev)',
  'CREATE TABLE IF NOT EXISTS login_fails (k TEXT PRIMARY KEY, n INTEGER NOT NULL, until INTEGER NOT NULL)',
];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // Static files are served before this Worker runs; anything else that isn't the API is a 404.
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    try {
      return await api(request, env, url);
    } catch (e) {
      // D1 unavailable or over its daily limit: the app keeps everything on the device and retries later.
      return json({ error: 'unavailable' }, 503);
    }
  },
};

async function api(request, env, url) {
  const path = url.pathname;
  const method = request.method;
  if (method === 'POST') {
    // Writes must come from this app: same origin, JSON, and a custom header other sites can't send.
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return json({ error: 'origin' }, 403);
    if (request.headers.get('X-Armstrong') !== '1') return json({ error: 'header' }, 403);
  }
  if (path === '/api/session' && method === 'GET') {
    return json({ app: 'armstrong', signedIn: await signedIn(request, env), ready: !!env.PASSCODE });
  }
  if (path === '/api/login' && method === 'POST') return login(request, env);
  if (path === '/api/logout' && method === 'POST') {
    return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0` });
  }
  if (!(await signedIn(request, env))) return json({ error: 'signin' }, 401);
  if (path === '/api/pull' && method === 'GET') return pull(env, url);
  if (path === '/api/push' && method === 'POST') return push(request, env);
  return json({ error: 'not found' }, 404);
}

// ───────── Responses ─────────
function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers },
  });
}
async function readJson(request) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.includes('application/json')) return null;
  const text = await request.text();
  if (text.length > MAX_BODY) return null;
  try { return JSON.parse(text); } catch (e) { return null; }
}

// ───────── D1, with tables created on first use ─────────
async function withSchema(env, fn) {
  try {
    return await fn();
  } catch (e) {
    if (!/no such table/i.test(String(e && e.message))) throw e;
    await env.DB.batch(SCHEMA.map(s => env.DB.prepare(s)));
    return fn();
  }
}

// ───────── Login ─────────
const enc = new TextEncoder();
const b64url = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function hmac(secret, msg) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, enc.encode(msg)));
}
async function sha256(s) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
}
async function sameSecret(a, b) {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  return crypto.subtle.timingSafeEqual(x, y);
}
function cookieOf(request) {
  const raw = request.headers.get('Cookie') || '';
  for (const part of raw.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === COOKIE) return part.slice(i + 1).trim();
  }
  return '';
}
async function signedIn(request, env) {
  if (!env.PASSCODE) return false;
  const [v, iat, sig] = cookieOf(request).split('.');
  if (v !== 'v1' || !/^\d{10,14}$/.test(iat || '') || !sig) return false;
  const age = Date.now() - Number(iat);
  if (age < -60_000 || age > SESSION_DAYS * 86_400_000) return false;
  const want = await hmac(env.PASSCODE, `armstrong-session:${iat}`);
  return sameSecret(sig, want);
}
async function login(request, env) {
  if (!env.PASSCODE) return json({ error: 'not-ready' }, 503);
  const body = await readJson(request);
  const pass = body && typeof body.passcode === 'string' ? body.passcode.slice(0, 200) : '';
  const now = Date.now();
  const ipKey = `ip:${[...(await sha256(`armstrong:${request.headers.get('CF-Connecting-IP') || 'local'}`)).slice(0, 8)].map(b => b.toString(16).padStart(2, '0')).join('')}`;
  return withSchema(env, async () => {
    const rows = (await env.DB.prepare('SELECT k, n, until FROM login_fails WHERE k IN (?1, ?2)').bind(ipKey, 'all').all()).results || [];
    const row = k => rows.find(r => r.k === k && r.until > now);
    const ip = row(ipKey);
    const all = row('all');
    const blocked = (ip && ip.n >= IP_TRIES && ip) || (all && all.n >= ALL_TRIES && all);
    if (blocked) return json({ error: 'locked', minutes: Math.max(1, Math.ceil((blocked.until - now) / 60000)) }, 429);
    if (pass && (await sameSecret(pass, env.PASSCODE))) {
      if (ip) await env.DB.prepare('DELETE FROM login_fails WHERE k = ?1').bind(ipKey).run();
      const iat = String(now);
      const token = `v1.${iat}.${await hmac(env.PASSCODE, `armstrong-session:${iat}`)}`;
      return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${token}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}` });
    }
    // Count the wrong try. A window starts with the first wrong try and isn't extended by later ones.
    const bump = 'INSERT INTO login_fails (k, n, until) VALUES (?1, 1, ?2) ON CONFLICT(k) DO UPDATE SET n = CASE WHEN login_fails.until > ?3 THEN login_fails.n + 1 ELSE 1 END, until = CASE WHEN login_fails.until > ?3 THEN login_fails.until ELSE ?2 END';
    await env.DB.batch([
      env.DB.prepare(bump).bind(ipKey, now + IP_WINDOW_MS, now),
      env.DB.prepare(bump).bind('all', now + ALL_WINDOW_MS, now),
    ]);
    const left = Math.max(0, IP_TRIES - ((ip ? ip.n : 0) + 1));
    return json({ error: 'wrong', left }, 401);
  });
}

// ───────── Sync ─────────
async function pull(env, url) {
  const since = Math.max(0, parseInt(url.searchParams.get('since') || '0', 10) || 0);
  return withSchema(env, async () => {
    const rows = (await env.DB.prepare('SELECT id, data, rev FROM docs WHERE rev > ?1 ORDER BY rev LIMIT ?2').bind(since, PULL_LIMIT).all()).results || [];
    const docs = [];
    rows.forEach(r => { try { docs.push({ id: r.id, data: JSON.parse(r.data) }); } catch (e) {} });
    return json({ rev: rows.length ? rows[rows.length - 1].rev : since, more: rows.length === PULL_LIMIT, docs });
  });
}

async function push(request, env) {
  const body = await readJson(request);
  const list = body && Array.isArray(body.docs) ? body.docs.slice(0, MAX_DOCS_PER_PUSH) : null;
  if (!list) return json({ error: 'bad request' }, 400);
  const out = [];
  await withSchema(env, async () => {
    for (const d of list) {
      const doc = cleanDoc(d);
      if (!doc) continue;
      out.push({ id: doc.id, data: await saveDoc(env, doc.id, doc.data) });
    }
  });
  return json({ ok: true, docs: out });
}

function cleanDoc(d) {
  if (!d || typeof d.id !== 'string' || !d.data || typeof d.data !== 'object' || Array.isArray(d.data)) return null;
  if (JSON.stringify(d.data).length > MAX_DOC) return null;
  if (d.id === 'profile') {
    // Body weight and the energy settings (resting energy from a test, its date and weight, movement, target).
    const data = { updatedAt: Number(d.data.updatedAt) || 0 };
    PROFILE_FIELDS.forEach(f => { data[f] = String(d.data[f] ?? '').trim().slice(0, 12); });
    return { id: 'profile', data };
  }
  if (!DATE_RE.test(d.id)) return null;
  const s = d.data.state;
  if (s && (typeof s !== 'object' || Array.isArray(s))) return null;
  return { id: d.id, data: { ...d.data, date: d.id, state: s || {} } };
}

// Merge with what's stored, then write only if something changed. The write is conditional on the row
// not having changed since it was read, so two devices saving at once can't undo each other.
async function saveDoc(env, id, incoming) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const cur = await env.DB.prepare('SELECT data FROM docs WHERE id = ?1').bind(id).first();
    let stored = null;
    if (cur) { try { stored = JSON.parse(cur.data); } catch (e) { stored = null; } }
    const merged = id === 'profile' ? mergeProfile(stored, incoming) : mergeDay(stored, incoming);
    const text = JSON.stringify(merged);
    if (cur && text === cur.data) return merged;
    const updatedAt = Number(merged.updatedAt) || Date.now();
    const res = cur
      ? await env.DB.prepare('UPDATE docs SET data = ?2, updated_at = ?3, rev = (SELECT COALESCE(MAX(rev), 0) + 1 FROM docs) WHERE id = ?1 AND data = ?4').bind(id, text, updatedAt, cur.data).run()
      : await env.DB.prepare('INSERT INTO docs (id, data, updated_at, rev) VALUES (?1, ?2, ?3, (SELECT COALESCE(MAX(rev), 0) + 1 FROM docs)) ON CONFLICT(id) DO NOTHING').bind(id, text, updatedAt).run();
    if (res.meta && res.meta.changes) return merged;
  }
  throw new Error('busy');
}

// Body weight: the newer one wins.
function mergeProfile(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (b.updatedAt || 0) > (a.updatedAt || 0) ? b : a;
}

// A workout day: each exercise keeps whichever copy was changed last (its "t" time), so an older copy
// never overwrites a newer entry, and entries logged on different devices are all kept. Whether the
// day is finished, and its session details, follow whichever copy changed those last ("metaAt").
// Keep in step with mergeDay in index.html.
function mergeDay(a, b) {
  if (!a) return b;
  if (!b) return a;
  const ta = a.updatedAt || 0;
  const tb = b.updatedAt || 0;
  const newer = tb > ta ? b : a;
  const state = {};
  const sa = a.state || {};
  const sb = b.state || {};
  new Set([...Object.keys(sa), ...Object.keys(sb)]).forEach(id => {
    const ea = sa[id];
    const eb = sb[id];
    if (!ea || !eb) { state[id] = ea || eb; return; }
    const xa = ea.t || 0;
    const xb = eb.t || 0;
    state[id] = xb > xa ? eb : xa > xb ? ea : newer === b ? eb : ea;
  });
  const ma = a.metaAt || 0;
  const mb = b.metaAt || 0;
  const meta = mb > ma ? b : ma > mb ? a : newer;
  const out = { ...newer, date: a.date || b.date, state, locked: !!meta.locked, updatedAt: Math.max(ta, tb) };
  if (meta.session) out.session = meta.session; else delete out.session;
  if (ma || mb) out.metaAt = Math.max(ma, mb);
  return out;
}
