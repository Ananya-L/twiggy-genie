import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { getDb } from "@/db";
import { bearer, findToken, withinLimit } from "@/lib/auth";
import { createMcpServer } from "@/lib/mcp/server";

export const dynamic = "force-dynamic";

// Safe to open to any origin: only the Authorization header is read, never cookies.
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version",
};

// Many LLM clients send null for an optional argument they have no value for. Treat it as left out.
function withoutNulls(body: string) {
  try {
    const json = JSON.parse(body);
    for (const message of [json].flat()) {
      const args = message?.method === "tools/call" ? message.params?.arguments : undefined;
      for (const [key, value] of Object.entries(args ?? {})) if (value === null) delete args[key];
    }
    return JSON.stringify(json);
  } catch {
    return body; // the library reports the parse error
  }
}

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

// Stateless: no session id, so any server instance can answer. GET gets a 405 from Next.js.
export async function POST(request: Request) {
  const db = getDb();
  const user = await findToken(db, bearer(request));
  if (!user) {
    // Tells an OAuth client where to sign in. A pasted bearer token works as before.
    const where = `Bearer resource_metadata="${new URL(request.url).origin}/.well-known/oauth-protected-resource"`;
    return Response.json({ error: "Send a valid bearer token." }, { status: 401, headers: { ...CORS, "www-authenticate": where, "access-control-expose-headers": "www-authenticate" } });
  }
  // Far above what a person or a test run does; it only stops a runaway client.
  if (!(await withinLimit(db, `mcp:${user.userId}`, 600, 60))) {
    return Response.json({ error: "Too many requests. Wait a minute." }, { status: 429, headers: { ...CORS, "retry-after": "60" } });
  }
  const body = await request.text();
  if (body.length > 100_000) return Response.json({ error: "Body too large." }, { status: 413, headers: CORS });

  // The library rejects clients that do not list both types; plain JSON clients are fine here.
  const headers = new Headers(request.headers);
  headers.set("accept", "application/json, text/event-stream");

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await createMcpServer(db, user.userId).connect(transport);
  const response = await transport.handleRequest(new Request(request.url, { method: "POST", headers, body: withoutNulls(body) }));
  for (const [name, value] of Object.entries(CORS)) response.headers.set(name, value);
  return response;
}
