import { z } from "zod";
import { getDb } from "@/db";
import { clientIp, withinLimit } from "@/lib/auth";
import { OPEN, registerClient, safeRedirect } from "@/lib/oauth";

const schema = z.looseObject({
  client_name: z.string().max(60).optional(),
  redirect_uris: z.array(z.string().refine(safeRedirect)).min(1).max(5),
});

const bad = (status: number, error: string) => Response.json({ error }, { status, headers: OPEN });

export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `oauth-register:${clientIp(request)}`, 30, 3600))) return bad(429, "slow_down");
  const text = await request.text();
  let body;
  try {
    body = schema.parse(JSON.parse(text.slice(0, 5000)));
  } catch {
    return bad(400, "invalid_client_metadata");
  }
  const name = body.client_name?.replace(/\p{C}/gu, "").trim() || "An assistant";
  const client_id = await registerClient(db, name, body.redirect_uris);
  return Response.json({
    client_id, client_name: name, redirect_uris: body.redirect_uris,
    token_endpoint_auth_method: "none", grant_types: ["authorization_code"], response_types: ["code"],
  }, { status: 201, headers: OPEN });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: OPEN });
