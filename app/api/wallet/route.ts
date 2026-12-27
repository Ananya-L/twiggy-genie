import { z } from "zod";
import { getDb } from "@/db";
import { balance, redeem } from "@/lib/commerce/wallet";
import { error, readBody } from "@/lib/http";
import { keys } from "@/lib/razorpay";
import { sessionUser } from "@/lib/session";

export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  return Response.json({ balance: await balance(getDb(), userId), cards: Boolean(keys()) });
}

export async function POST(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, z.strictObject({ code: z.string().max(30) }));
  if ("response" in body) return body.response;
  const result = await redeem(getDb(), userId, body.data.code);
  return result.ok ? Response.json(result) : error(409, result.message);
}
