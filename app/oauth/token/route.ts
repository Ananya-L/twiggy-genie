import { getDb } from "@/db";
import { clientIp, withinLimit } from "@/lib/auth";
import { exchangeCode, OPEN, TOKEN_DAYS } from "@/lib/oauth";

const bad = (status: number, error: string) => Response.json({ error }, { status, headers: { ...OPEN, "cache-control": "no-store" } });

export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `oauth-token:${clientIp(request)}`, 60, 3600))) return bad(429, "slow_down");
  const form = new URLSearchParams((await request.text()).slice(0, 5000));
  if (form.get("grant_type") !== "authorization_code") return bad(400, "unsupported_grant_type");
  const token = await exchangeCode(db, {
    code: form.get("code") ?? "", clientId: form.get("client_id") ?? "",
    redirectUri: form.get("redirect_uri") ?? "", verifier: form.get("code_verifier") ?? "",
  });
  if (!token) return bad(400, "invalid_grant");
  return Response.json({ access_token: token, token_type: "Bearer", expires_in: TOKEN_DAYS * 86_400 }, { headers: { ...OPEN, "cache-control": "no-store" } });
}

export const OPTIONS = () => new Response(null, { status: 204, headers: OPEN });
