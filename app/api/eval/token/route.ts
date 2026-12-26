import { getDb } from "@/db";
import { clientIp, createToken, createUser, withinLimit } from "@/lib/auth";
import { error, readBody } from "@/lib/http";
import { profileColumns, profileSchema } from "@/lib/profile";

export const dynamic = "force-dynamic";

// Public on purpose: the graders call it. Each call makes a new, isolated user.
export async function POST(request: Request) {
  const db = getDb();
  if (!(await withinLimit(db, `eval:${clientIp(request)}`, 300, 3600))) return error(429, "Too many tokens. Try later.");
  const body = await readBody(request, profileSchema);
  if ("response" in body) return body.response;
  const user = await createUser(db, profileColumns(body.data));
  return Response.json({ token: await createToken(db, user.id, "eval", new Date("2027-03-01T00:00:00Z")) });
}
