import { z } from "zod";
import { getDb } from "@/db";
import { withinLimit } from "@/lib/auth";
import { error, readBody } from "@/lib/http";
import { confirmTopUp, createTopUp, keys, TOP_UPS } from "@/lib/razorpay";
import { sessionUser } from "@/lib/session";

const schema = z.union([
  z.strictObject({ rupees: z.literal(TOP_UPS) }),
  z.strictObject({ razorpay_order_id: z.string().max(60), razorpay_payment_id: z.string().max(60), razorpay_signature: z.string().max(128) }),
]);

export async function POST(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  if (!keys()) return error(503, "Card payments are not switched on here. Use a coupon.");
  const db = getDb();
  if (!(await withinLimit(db, `topup:${userId}`, 20, 3600))) return error(429, "Too many payments. Try later.");
  const body = await readBody(request, schema);
  if ("response" in body) return body.response;
  try {
    if ("rupees" in body.data) return Response.json(await createTopUp(userId, body.data.rupees));
    const result = await confirmTopUp(db, userId, body.data);
    return result.ok ? Response.json(result) : error(409, result.message);
  } catch (failed) {
    console.error(failed);
    return error(502, "The payment service did not answer. Try again.");
  }
}
