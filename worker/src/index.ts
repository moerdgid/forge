/// <reference types="@cloudflare/workers-types" />
import { neon } from '@neondatabase/serverless';

type Env = {
  DATABASE_URL: string;
  ASSETS: Fetcher;
  FORGE_SETUP_KEY?: string;
};
type Profile = { id: string; email: string; name: string };
type Account = Profile & { password_hash: string; password_salt: string };

const algorithm = "PBKDF2-SHA256";
const iterations = 100000;
const sessionSeconds = 30 * 24 * 60 * 60;

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
const hex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
const bytesFromHex = (value: string) =>
  new Uint8Array(value.match(/.{2}/g)!.map((b) => parseInt(b, 16)));
const sha256 = async (value: string) =>
  hex(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
    ),
  );
async function derive(password: string, salt: string) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  return hex(
    new Uint8Array(
      await crypto.subtle.deriveBits(
        {
          name: "PBKDF2",
          salt: bytesFromHex(salt),
          iterations,
          hash: "SHA-256",
        },
        key,
        256,
      ),
    ),
  );
}
const sessionCookie = (token: string, age: number, secure: boolean) =>
  `forge_session=${token}; Path=/; HttpOnly; SameSite=Lax; ${secure ? "Secure; " : ""}Max-Age=${age}`;

function readToken(request: Request) {
  const token = /(?:^|;\s*)forge_session=([^;]+)/.exec(
    request.headers.get("Cookie") || "",
  )?.[1];
  return token && /^[a-f0-9-]{36}$/.test(token) ? token : null;
}

async function getUser(request: Request, env: Env): Promise<Profile | null> {
  const token = readToken(request);
  if (!token) return null;
  const sql = neon(env.DATABASE_URL);
  const [profile] = (await sql`
    SELECT u.user_id AS id, u.email, u.name
    FROM auth.sessions s
    JOIN core.users u ON u.user_id = s.user_id
    WHERE s.token_hash = ${await sha256(token)}
      AND s.revoked_at IS NULL AND s.expires_at > NOW()
  `) as Profile[];
  return profile ?? null;
}

async function issueSession(env: Env, { id, email, name }: Profile, secure: boolean) {
  const sql = neon(env.DATABASE_URL);
  const token = crypto.randomUUID();
  await sql`
    INSERT INTO auth.sessions (token_hash, user_id, expires_at)
    VALUES (${await sha256(token)}, ${id}, NOW() + INTERVAL '720 hours')
  `;
  // Explicitly select public fields even when the caller supplies a full account.
  const response = json({ user: { id, email, name } });
  response.headers.set("Set-Cookie", sessionCookie(token, sessionSeconds, secure));
  return response;
}

function validChanges(changes: Record<string, unknown>): boolean {
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return false;
  const keys = Object.keys(changes);
  if (!keys.length || keys.some(k => !["routines","history","active","dates","favorites"].includes(k))) return false;
  for (const key of ["favorites", "dates"]) {
    const items = changes[key];
    if (items !== undefined && (!Array.isArray(items) || items.some(x => typeof x !== "string"))) return false;
  }
  const routines = changes.routines;
  if (routines !== undefined && (!Array.isArray(routines) ||
      routines.some(r => !r?.id || typeof r.name !== "string" || !Array.isArray(r.exercises) || !r.updatedAt) ||
      new Set(routines.map(r => r.id)).size !== routines.length)) return false;
  const active = changes.active as Record<string, unknown> | null;
  if (active != null && (!active.id || !active.startedAt || active.finishedAt != null ||
      !Array.isArray(active.exercises))) return false;
  const history = changes.history;
  return history === undefined || (Array.isArray(history) && history.every(w =>
    w?.id && w.startedAt && w.finishedAt && Array.isArray(w.exercises) && w.exercises.length > 0));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    const secure = url.protocol === "https:";
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const user = await getUser(request, env);
      return user ? json({ user }) : json({ error: "Unauthorized" }, 401);
    }
    if (url.pathname === "/api/auth/setup-status" && request.method === "GET") {
      const sql = neon(env.DATABASE_URL);
      const rows = await sql`SELECT 1 FROM core.users LIMIT 1`;
      return json({ setupAvailable: rows.length === 0 });
    }
    if (
      (url.pathname === "/api/auth/register" ||
        url.pathname === "/api/auth/login") &&
      request.method === "POST"
    ) {
      let body: Record<string, unknown>;
      try {
        body = (await request.json()) as Record<string, unknown>;
      } catch {
        return json({ error: "Invalid request" }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return json({ error: "Invalid request" }, 400);
      const sql = neon(env.DATABASE_URL);
      const email = String(body.email || "")
        .trim()
        .toLowerCase();
      const password = String(body.password || "");
      if (
        !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        email.length > 254 ||
        !password ||
        password.length > 1024
      )
        return json({ error: "Invalid email or password" }, 400);
      if (url.pathname === "/api/auth/register") {
        const name = String(body.name || "").trim();
        if (
          !env.FORGE_SETUP_KEY ||
          env.FORGE_SETUP_KEY.length < 24 ||
          body.setupKey !== env.FORGE_SETUP_KEY
        )
          return json({ error: "Invalid setup key" }, 403);
        if (name.length < 1 || name.length > 100 || password.length < 8)
          return json(
            {
              error: "Enter your name and a password of at least 8 characters",
            },
            400,
          );
        const id = crypto.randomUUID();
        const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
        const passwordHash = await derive(password, salt);
        // Serialize first-account setup, then create both records atomically.
        const [, inserted] = await sql.transaction([
          sql`SELECT pg_advisory_xact_lock(524031, 1)`,
          sql`
            WITH created AS (
              INSERT INTO core.users (user_id, email, name)
              SELECT ${id}::uuid, ${email}, ${name}
              WHERE NOT EXISTS (SELECT 1 FROM core.users)
              ON CONFLICT DO NOTHING
              RETURNING user_id
            )
            INSERT INTO auth.credentials
              (user_id, password_hash, password_salt, algorithm, iterations)
            SELECT user_id, ${passwordHash}, ${salt}, ${algorithm}, ${iterations}
            FROM created
            RETURNING user_id
          `,
        ]);
        if (!inserted.length)
          return json({ error: "Registration is closed" }, 403);
        return issueSession(env, { id, email, name }, secure);
      }
      const [user] = (await sql`
        SELECT u.user_id AS id, u.email, u.name, c.password_hash, c.password_salt
        FROM core.users u
        JOIN auth.credentials c ON c.user_id = u.user_id
        WHERE u.email = ${email}
          AND c.algorithm = ${algorithm} AND c.iterations = ${iterations}
      `) as Account[];

      // Run a comparable hash even for unknown accounts.
      const candidate = await derive(
        password,
        user?.password_salt || "00000000000000000000000000000000",
      );
      if (!user || candidate !== user.password_hash)
        return json({ error: "Invalid email or password" }, 401);
      return issueSession(env, user, secure);
    }
    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      const token = readToken(request);
      if (token) {
        const sql = neon(env.DATABASE_URL);
        await sql`
          UPDATE auth.sessions SET revoked_at = NOW()
          WHERE token_hash = ${await sha256(token)} AND revoked_at IS NULL
        `;
      }
      const response = json({ ok: true });
      response.headers.set("Set-Cookie", sessionCookie("", 0, secure));
      return response;
    }
    // Relational sync. The authenticated session is the only source of the user ID.
    if (url.pathname === "/api/sync" && ["GET", "PUT"].includes(request.method)) {
      const user = await getUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401);
      const sql = neon(env.DATABASE_URL);
      if (request.method === "GET") {
        const [row] = await sql`SELECT forge.read_state(${user.id}::uuid) AS state`;
        return json({ owner: user.id, state: row.state });
      }
      if (!request.headers.get("Content-Type")?.startsWith("application/json"))
        return json({ error: "JSON required" }, 415);
      const raw = await request.text();
      if (new TextEncoder().encode(raw).length > 2000000)
        return json({ error: "Changes too large" }, 413);
      let body: Record<string, unknown>;
      try {
        body = JSON.parse(raw);
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }
      if (body?.owner !== user.id || !Number.isSafeInteger(body.revision))
        return json({ error: "Reload this account before saving" }, 409);
      const changes = body.changes as Record<string, unknown>;
      if (!validChanges(changes)) return json({ error: "Invalid training data" }, 400);
      const [row] = await sql`
        SELECT forge.apply_changes(${user.id}::uuid, ${body.revision}::bigint,
          ${JSON.stringify(changes)}::jsonb) AS revision
      `;
      if (row.revision == null) return json({ error: "Newer changes exist" }, 409);
      return json({ revision: Number(row.revision) });
    }
    if (url.pathname.startsWith("/api/"))
      return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
