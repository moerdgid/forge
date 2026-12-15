type Env = { DB: D1Database; ASSETS: Fetcher; FULCRUM_HANDOFF_SECRET: string };
type Identity = { sub: string; name: string; email: string; aud: string; exp: number; nonce: string };
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
const hash = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))), b => b.toString(16).padStart(2, "0")).join("");
const decode = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
const hexEqual = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((v, i) => v === b[i]);
async function verify(assertion: string, secret: string): Promise<Identity | null> {
  const parts = assertion.split(".");
  if (parts.length !== 2 || assertion.length > 4096 || !secret || secret.length < 32) return null;
  try {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const actual = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(parts[0])));
    if (!hexEqual(actual, decode(parts[1]))) return null;
    const data = JSON.parse(new TextDecoder().decode(decode(parts[0]))) as Identity;
    if (data.aud !== "forge.moerdyk.dev" || !Number.isInteger(data.exp) || data.exp <= Date.now()/1000 || data.exp > Date.now()/1000+120 || !data.nonce || !data.sub || !data.email) return null;
    return data;
  } catch { return null; }
}
async function session(request: Request, env: Env) {
  const token = /(?:^|; )forge_session=([^;]+)/.exec(request.headers.get("Cookie") || "")?.[1];
  if (!token || !/^[0-9a-f-]{36}$/.test(token)) return null;
  return env.DB.prepare("SELECT user_id FROM forge_sessions WHERE token_hash=? AND revoked_at IS NULL AND expires_at>unixepoch()")
    .bind(await hash(token)).first<{user_id:string}>();
}
const cookie = (token: string, age: number) => `forge_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/auth/callback" && request.method === "GET") {
      const assertion = url.searchParams.get("assertion") || "";
      const person = await verify(assertion, env.FULCRUM_HANDOFF_SECRET);
      if (!person) return json({error:"Invalid or expired Nexus sign-in"}, 401);
      // A unique nonce makes an otherwise valid signed assertion single-use.
      const nonceHash = await hash(person.nonce);
      const inserted = await env.DB.prepare("INSERT OR IGNORE INTO forge_auth_codes(code_hash,user_id,expires_at,consumed_at) VALUES(?,?,?,unixepoch())")
        .bind(nonceHash,person.sub,person.exp).run();
      if (!inserted.meta.changes) return json({error:"Sign-in link already used"}, 401);
      const token = crypto.randomUUID();
      await env.DB.prepare("INSERT INTO forge_sessions(token_hash,user_id,expires_at) VALUES(?,?,unixepoch()+604800)")
        .bind(await hash(token),person.sub).run();
      return new Response(null,{status:302,headers:{Location:"/", "Set-Cookie":cookie(token,604800),"Cache-Control":"no-store","Referrer-Policy":"no-referrer"}});
    }
    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const person = await session(request,env);
      return person ? json({id:person.user_id}) : json({error:"Unauthorized"},401);
    }
    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      const token = /(?:^|; )forge_session=([^;]+)/.exec(request.headers.get("Cookie") || "")?.[1];
      if(token) await env.DB.prepare("UPDATE forge_sessions SET revoked_at=unixepoch() WHERE token_hash=?").bind(await hash(token)).run();
      const response = json({ok:true}); response.headers.set("Set-Cookie",cookie("",0)); return response;
    }
    if (url.pathname.startsWith("/api/")) return json({error:"Not found"},404);
    return env.ASSETS.fetch(request);
  }
} satisfies ExportedHandler<Env>;
