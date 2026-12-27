import { z } from "zod";
import { getDb } from "@/db";
import { rateOrder, ratingOf } from "@/lib/commerce/account";
import { error, readBody } from "@/lib/http";
import { sessionUser } from "@/lib/session";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  return Response.json({ stars: await ratingOf(getDb(), userId, (await params).id) });
}

export async function POST(request: Request, { params }: Params) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, z.strictObject({ stars: z.number().int().min(1).max(5) }));
  if ("response" in body) return body.response;
  const result = await rateOrder(getDb(), userId, (await params).id, body.data.stars);
  return result.ok ? Response.json(result) : error(409, result.message);
}
