// The person's answer on the consent page. Only a signed-in web session, only from our own page.
import { z } from "zod";
import { getDb } from "@/db";
import { error, readBody } from "@/lib/http";
import { findClient, issueCode } from "@/lib/oauth";
import { sessionUser } from "@/lib/session";

const schema = z.strictObject({
  client_id: z.string().max(80), redirect_uri: z.string().max(300), state: z.string().max(500).optional(),
  code_challenge: z.string().min(43).max(128), allow: z.boolean(),
});

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const client = await findClient(getDb(), query.get("client_id") ?? "", query.get("redirect_uri") ?? "");
  if (!client) return error(400, "This sign-in link is not valid.");
  return Response.json({ name: client.name, signed_in: Boolean(await sessionUser(request)) });
}

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return error(403, "Wrong origin.");
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  const { client_id, redirect_uri, state, code_challenge, allow } = body.data;
  const db = getDb();
  if (!(await findClient(db, client_id, redirect_uri))) return error(400, "This sign-in link is not valid.");
  const to = new URL(redirect_uri);
  if (allow) to.searchParams.set("code", await issueCode(db, { clientId: client_id, userId, redirectUri: redirect_uri, challenge: code_challenge }));
  else to.searchParams.set("error", "access_denied");
  if (state) to.searchParams.set("state", state);
  return Response.json({ redirect: to.toString() });
}
