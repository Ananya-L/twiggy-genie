import { z } from "zod";
import { getDb } from "@/db";
import { withinLimit } from "@/lib/auth";
import { createGroup } from "@/lib/commerce/group";
import { error, readBody } from "@/lib/http";
import { sessionUser } from "@/lib/session";

export async function POST(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, z.strictObject({ restaurant_id: z.string().max(10) }));
  if ("response" in body) return body.response;
  const db = getDb();
  if (!(await withinLimit(db, `group:${userId}`, 30, 3600))) return error(429, "Too many group orders. Try later.");
  const result = await createGroup(db, userId, body.data.restaurant_id);
  return result.ok ? Response.json(result) : error(409, result.message);
}
