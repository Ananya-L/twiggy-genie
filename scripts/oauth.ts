// Live check of OAuth sign-in as an outside assistant would do it, using a demo session as the person.
// Run: npm run test:oauth -- https://your-app
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const redirect_uri = "http://localhost:6274/callback";
const send = (path: string, init: RequestInit = {}) => fetch(base + path, init);
const json = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  send(path, { method: "POST", headers: { "content-type": "application/json", origin: base, ...headers }, body: JSON.stringify(body) });
const rpc = (token?: string) => json("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, token ? { authorization: `Bearer ${token}` } : {});

const refused = await rpc();
assert.equal(refused.status, 401);
const where = /resource_metadata="([^"]+)"/.exec(refused.headers.get("www-authenticate") ?? "")![1];
const { authorization_servers } = await (await fetch(where)).json();
const server = await (await fetch(`${authorization_servers[0]}/.well-known/oauth-authorization-server`)).json();
assert.ok(server.code_challenge_methods_supported.includes("S256"));

const { client_id } = await (await json("/oauth/register", { client_name: "Live check", redirect_uris: [redirect_uri] })).json();
const cookie = (await json("/api/auth/demo", {})).headers.get("set-cookie")!.split(";")[0];
const verifier = randomBytes(32).toString("base64url");
const code_challenge = createHash("sha256").update(verifier).digest("base64url");
const { redirect } = await (await json("/api/oauth/approve", { client_id, redirect_uri, code_challenge, allow: true }, { cookie })).json();
const form = new URLSearchParams({ grant_type: "authorization_code", code: new URL(redirect).searchParams.get("code")!, client_id, redirect_uri, code_verifier: verifier });
const { access_token } = await (await send("/oauth/token", { method: "POST", body: form })).json();
const tools = await (await rpc(access_token)).json();
assert.equal(tools.result.tools.length, 8);
console.log(`oauth sign-in passed against ${base}`);
