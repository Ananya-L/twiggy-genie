import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, expect, test, vi } from "vitest";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { safeRedirect } from "../lib/oauth";

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/db", () => ({ getDb: () => holder.db }));

const demo = await import("../app/api/auth/demo/route");
const register = await import("../app/oauth/register/route");
const approve = await import("../app/api/oauth/approve/route");
const token = await import("../app/oauth/token/route");
const mcp = await import("../app/mcp/route");

beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  holder.db = local;
  await seed(local as unknown as Db);
}, 60_000);

const BACK = "http://localhost:6274/callback";
const verifier = "v".repeat(50);
const challenge = createHash("sha256").update(verifier).digest("base64url");
const json = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

async function signedInCode(headers: Record<string, string> = {}) {
  const cookie = (await demo.POST(new Request("http://localhost/api/auth/demo", { method: "POST" }))).headers.get("set-cookie")!.split(";")[0];
  const { client_id } = await (await register.POST(json("http://localhost/oauth/register", { client_name: "Test", redirect_uris: [BACK] }))).json();
  const res = await approve.POST(json("http://localhost/api/oauth/approve", { client_id, redirect_uri: BACK, state: "s1", code_challenge: challenge, allow: true }, { cookie, ...headers }));
  return { res, client_id, cookie };
}
const swap = (fields: Record<string, string>) => token.POST(new Request("http://localhost/oauth/token", {
  method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ grant_type: "authorization_code", redirect_uri: BACK, code_verifier: verifier, ...fields }),
}));

test("register, approve, swap the code, and the token opens /mcp", async () => {
  const { res, client_id } = await signedInCode();
  const to = new URL((await res.json()).redirect);
  expect(to.searchParams.get("state")).toBe("s1");
  const code = to.searchParams.get("code")!;
  const { access_token } = await (await swap({ code, client_id })).json();
  const list = await mcp.POST(json("http://localhost/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { authorization: `Bearer ${access_token}` }));
  expect((await list.json()).result.tools).toHaveLength(8);
  expect((await swap({ code, client_id })).status).toBe(400); // once only
});

test.each([["a wrong verifier", { code_verifier: "x".repeat(50) }], ["another client", { client_id: "client_other" }], ["another address", { redirect_uri: "http://localhost:1/x" }]])("a code is refused with %s", async (_, change) => {
  const { res, client_id } = await signedInCode();
  const code = new URL((await res.json()).redirect).searchParams.get("code")!;
  expect((await swap({ code, client_id, ...change })).status).toBe(400);
});

test("approving needs a session and our own page", async () => {
  expect((await approve.POST(json("http://localhost/api/oauth/approve", {}))).status).toBe(401);
  expect((await signedInCode({ origin: "https://evil.example" })).res.status).toBe(403);
});

test("an unregistered return address is refused", async () => {
  const { client_id, cookie } = await signedInCode();
  const res = await approve.POST(json("http://localhost/api/oauth/approve", { client_id, redirect_uri: "https://evil.example/x", code_challenge: challenge, allow: true }, { cookie }));
  expect(res.status).toBe(400);
});

test("which return addresses are safe", () => {
  for (const good of ["https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1:5000/cb", "cursor://anysphere.cursor-mcp/oauth/callback"]) expect(safeRedirect(good), good).toBe(true);
  for (const bad of ["http://evil.example/cb", "javascript:alert(1)", "data:text/html,x", "https://a.example/cb#x", "https://u:p@a.example/", "nonsense"]) expect(safeRedirect(bad), bad).toBe(false);
});

test("/mcp without a token says where to sign in", async () => {
  const res = await mcp.POST(json("http://localhost/mcp", {}));
  expect(res.status).toBe(401);
  expect(res.headers.get("www-authenticate")).toContain("/.well-known/oauth-protected-resource");
});
