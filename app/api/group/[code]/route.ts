// The shared link. No account is needed to read it or add a dish: the unguessable code is the permission.
import { z } from "zod";
import { getDb } from "@/db";
import { ALLERGENS, DIETS } from "@/db/schema";
import { clientIp, withinLimit } from "@/lib/auth";
import { addToGroup, removeFromGroup, viewGroup } from "@/lib/commerce/group";
import { error, readBody } from "@/lib/http";
import { sessionUser } from "@/lib/session";

type Params = { params: Promise<{ code: string }> };

const line = z.strictObject({
  member: z.string().transform((s) => s.replace(/\p{C}/gu, "").trim()).pipe(z.string().min(1).max(30)),
  diet: z.enum(DIETS),
  allergens: z.array(z.enum(ALLERGENS)).max(ALLERGENS.length),
  dish_id: z.string().max(10),
  quantity: z.number().int().min(1).max(10),
});

export async function GET(request: Request, { params }: Params) {
  const result = await viewGroup(getDb(), (await params).code, await sessionUser(request));
  return result.ok ? Response.json(result) : error(404, result.message);
}

export async function POST(request: Request, { params }: Params) {
  const db = getDb();
  if (!(await withinLimit(db, `group-add:${clientIp(request)}`, 120, 3600))) return error(429, "Too many additions. Try later.");
  const body = await readBody(request, line);
  if ("response" in body) return body.response;
  const { dish_id, ...rest } = body.data;
  const result = await addToGroup(db, (await params).code, { ...rest, dishId: dish_id });
  return result.ok ? Response.json(result) : error(409, result.message);
}

export async function DELETE(request: Request, { params }: Params) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const id = new URL(request.url).searchParams.get("line") ?? "";
  const result = await removeFromGroup(getDb(), (await params).code, userId, id);
  return result.ok ? Response.json(result) : error(404, result.message);
}
