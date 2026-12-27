// Wallet top-ups through Razorpay. Only test keys are accepted, so no real money can move.
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Db } from "../db/index";
import { redemptions } from "../db/schema";
import { balance } from "./commerce/wallet";

export const TOP_UPS = [100, 500, 1000] as const;

export function keys() {
  const id = process.env.RAZORPAY_KEY_ID, secret = process.env.RAZORPAY_KEY_SECRET;
  return id?.startsWith("rzp_test_") && secret ? { id, secret } : undefined;
}

async function api(path: string, body?: object) {
  const k = keys()!;
  const response = await fetch(`https://api.razorpay.com/v1/${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Basic ${Buffer.from(`${k.id}:${k.secret}`).toString("base64")}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Razorpay answered ${response.status}`);
  return response.json() as Promise<{ id: string; amount: number; notes?: { user?: string } }>;
}

export async function createTopUp(userId: string, rupees: number) {
  const order = await api("orders", { amount: rupees * 100, currency: "INR", notes: { user: userId } });
  return { key: keys()!.id, order_id: order.id, amount: order.amount };
}

/** Adds the money only for a signed payment on an order made for this same person, and only once. */
export async function confirmTopUp(db: Db, userId: string, paid: { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string }) {
  const no = { ok: false as const, message: "That payment could not be checked. Nothing was added." };
  if (!/^order_[A-Za-z0-9]+$/.test(paid.razorpay_order_id)) return no;
  const expected = Buffer.from(createHmac("sha256", keys()!.secret).update(`${paid.razorpay_order_id}|${paid.razorpay_payment_id}`).digest("hex"));
  const got = Buffer.from(paid.razorpay_signature);
  if (expected.length !== got.length || !timingSafeEqual(expected, got)) return no;
  // The amount and owner come from Razorpay, never from the browser.
  const order = await api(`orders/${paid.razorpay_order_id}`);
  if (order.notes?.user !== userId) return no;
  await db.insert(redemptions).values({ userId, code: `razorpay:${order.id}`, amount: order.amount / 100 }).onConflictDoNothing();
  return { ok: true as const, balance: await balance(db, userId) };
}
