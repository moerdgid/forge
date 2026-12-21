type Env = { DB: D1Database; ASSETS: Fetcher; FORGE_SETUP_KEY: string };
type Account = { id: string; email: string; name: string; password_hash: string; password_salt: string };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
const bytesFromHex = (value: string) => new Uint8Array(value.match(/.{2}/g)!.map(b => parseInt(b, 16)));
const sha256 = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))));
async function derive(password: string, salt: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: bytesFromHex(salt), iterations: 100000, hash: 'SHA-256' }, key, 256)));
}
const sessionCookie = (token: string, age: number, secure: boolean) => `forge_session=${token}; Path=/; HttpOnly; SameSite=Lax; ${secure ? 'Secure; ' : ''}Max-Age=${age}`;
async function getUser(request: Request, env: Env) {
  const token = /(?:^|;\s*)forge_session=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1];
  if (!token || !/^[a-f0-9-]{36}$/.test(token)) return null;
  return env.DB.prepare(`SELECT u.id, u.email, u.name FROM forge_sessions s JOIN forge_users u ON u.id=s.user_id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>unixepoch()`).bind(await sha256(token)).first<{ id: string; email: string; name: string }>();
}
async function issueSession(env: Env, user: { id: string; email: string; name: string }, secure: boolean) {
  const token = crypto.randomUUID();
  await env.DB.prepare('INSERT INTO forge_sessions(token_hash,user_id,expires_at) VALUES(?,?,unixepoch()+2592000)').bind(await sha256(token), user.id).run();
  const response = json({ user });
  response.headers.set('Set-Cookie', sessionCookie(token, 2592000, secure));
  return response;
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const secure = url.protocol === 'https:';
    if (url.pathname === '/api/auth/me' && request.method === 'GET') {
      const user = await getUser(request, env);
      return user ? json({ user }) : json({ error: 'Unauthorized' }, 401);
    }
    if (url.pathname === '/api/auth/setup-status' && request.method === 'GET') {
      const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM forge_users').first<{ count: number }>();
      return json({ setupAvailable: count?.count === 0 });
    }
    if ((url.pathname === '/api/auth/register' || url.pathname === '/api/auth/login') && request.method === 'POST') {
      let body: Record<string, unknown>;
      try { body = await request.json() as Record<string, unknown>; } catch { return json({ error: 'Invalid request' }, 400); }
      const email = String(body.email || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !password || password.length > 1024) return json({ error: 'Invalid email or password' }, 400);
      if (url.pathname === '/api/auth/register') {
        const name = String(body.name || '').trim();
        if (!env.FORGE_SETUP_KEY || env.FORGE_SETUP_KEY.length < 24 || body.setupKey !== env.FORGE_SETUP_KEY) return json({ error: 'Invalid setup key' }, 403);
        if (name.length < 1 || name.length > 100 || password.length < 8) return json({ error: 'Enter your name and a password of at least 8 characters' }, 400);
        const id = crypto.randomUUID();
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const passwordHash = await derive(password, salt);
        // First-account-only setup. The conditional insert is atomic, preventing concurrent signups.
        const inserted = await env.DB.prepare(`INSERT INTO forge_users(id,email,name,password_hash,password_salt) SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM forge_users)`).bind(id, email, name, passwordHash, salt).run();
        if (!inserted.meta.changes) return json({ error: 'Registration is closed' }, 403);
        return issueSession(env, { id, email, name }, secure);
      }
      const user = await env.DB.prepare('SELECT id,email,name,password_hash,password_salt FROM forge_users WHERE email=?').bind(email).first<Account>();
      // Run a comparable hash even for unknown accounts.
      const candidate = await derive(password, user?.password_salt || '00000000000000000000000000000000');
      if (!user || candidate !== user.password_hash) return json({ error: 'Invalid email or password' }, 401);
      return issueSession(env, user, secure);
    }
    if (url.pathname === '/api/auth/logout' && request.method === 'POST') {
      const token = /(?:^|;\s*)forge_session=([^;]+)/.exec(request.headers.get('Cookie') || '')?.[1];
      if (token) await env.DB.prepare('UPDATE forge_sessions SET revoked_at=unixepoch() WHERE token_hash=?').bind(await sha256(token)).run();
      const response = json({ ok: true }); response.headers.set('Set-Cookie', sessionCookie('', 0, secure)); return response;
    }
    // Per-account snapshot of Forge's client-side training state.
    if (url.pathname === '/api/sync' && (request.method === 'GET' || request.method === 'PUT')) {
      const user = await getUser(request, env);
      if (!user) return json({ error: 'Unauthorized' }, 401);
      if (request.method === 'GET') {
        const row = await env.DB.prepare('SELECT payload, updated_at FROM forge_sync WHERE user_id=?').bind(user.id).first<{ payload: string; updated_at: number }>();
        return json({ snapshot: row ? JSON.parse(row.payload) : null, updatedAt: row?.updated_at ?? null });
      }
      if (Number(request.headers.get('Content-Length') || 0) > 2000000) return json({ error: 'Data too large' }, 413);
      let body: unknown;
      try { body = await request.json(); } catch { return json({ error: 'Invalid JSON' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid snapshot' }, 400);
      const snapshot = body as Record<string, unknown>;
      const allowed = ['forge:favorites', 'forge:routines:v1', 'forge:active-workout:v1', 'forge:workout-history:v1', 'forge:historical-workout-dates:v1'];
      if (Object.keys(snapshot).some(k => !allowed.includes(k)) || allowed.some(k => snapshot[k] !== null && typeof snapshot[k] !== 'string' && snapshot[k] !== undefined)) return json({ error: 'Invalid snapshot' }, 400);
      const payload = JSON.stringify(Object.fromEntries(allowed.map(k => [k, snapshot[k] ?? null])));
      if (payload.length > 2000000) return json({ error: 'Data too large' }, 413);
      await env.DB.prepare('INSERT INTO forge_sync(user_id,payload,updated_at) VALUES(?,?,unixepoch()) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(user.id, payload).run();
      return json({ ok: true });
    }
    if (url.pathname.startsWith('/api/')) return json({ error: 'Not found' }, 404);
    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;
