/// <reference types="@cloudflare/workers-types" />
import { neon } from "@neondatabase/serverless";

type Env = {
  DB: D1Database;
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

async function issueSession(
  env: Env,
  { id, email, name }: Profile,
  secure: boolean,
) {
  const sql = neon(env.DATABASE_URL);
  const token = crypto.randomUUID();
  await sql`
    INSERT INTO auth.sessions (token_hash, user_id, expires_at)
    VALUES (${await sha256(token)}, ${id}, NOW() + INTERVAL '720 hours')
  `;
  // Explicitly select public fields even when the caller supplies a full account.
  const response = json({ user: { id, email, name } });
  response.headers.set(
    "Set-Cookie",
    sessionCookie(token, sessionSeconds, secure),
  );
  return response;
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
    // Training data stays in D1 until the separate workout migration.
    // Per-account snapshot of Forge's client-side training state.
    if (
      url.pathname === "/api/sync" &&
      (request.method === "GET" || request.method === "PUT")
    ) {
      const user = await getUser(request, env);
      if (!user) return json({ error: "Unauthorized" }, 401);
      if (request.method === "GET") {
        const row = await env.DB.prepare(
          "SELECT payload, updated_at FROM forge_sync WHERE user_id=?",
        )
          .bind(user.id)
          .first<{ payload: string; updated_at: number }>();
        return json({
          snapshot: row ? JSON.parse(row.payload) : null,
          updatedAt: row?.updated_at ?? null,
        });
      }
      if (Number(request.headers.get("Content-Length") || 0) > 2000000)
        return json({ error: "Data too large" }, 413);
      let body: unknown;
      try {
        body = await request.json();
      } catch {
        return json({ error: "Invalid JSON" }, 400);
      }
      if (!body || typeof body !== "object" || Array.isArray(body))
        return json({ error: "Invalid snapshot" }, 400);
      const snapshot = body as Record<string, unknown>;
      const allowed = [
        "forge:favorites",
        "forge:routines:v1",
        "forge:active-workout:v1",
        "forge:workout-history:v1",
        "forge:historical-workout-dates:v1",
      ];
      if (
        Object.keys(snapshot).some((k) => !allowed.includes(k)) ||
        allowed.some(
          (k) =>
            snapshot[k] !== null &&
            typeof snapshot[k] !== "string" &&
            snapshot[k] !== undefined,
        )
      )
        return json({ error: "Invalid snapshot" }, 400);
      const payload = JSON.stringify(
        Object.fromEntries(allowed.map((k) => [k, snapshot[k] ?? null])),
      );
      if (payload.length > 2000000)
        return json({ error: "Data too large" }, 413);
      await env.DB.prepare(
        "INSERT INTO forge_sync(user_id,payload,updated_at) VALUES(?,?,unixepoch()) ON CONFLICT(user_id) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at",
      )
        .bind(user.id, payload)
        .run();
      return json({ ok: true });
    }
    if (url.pathname.startsWith("/api/"))
      return json({ error: "Not found" }, 404);
    return env.ASSETS.fetch(request);
  },
} satisfies ExportedHandler<Env>;
