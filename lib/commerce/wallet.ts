// Demo money only. It decides how an order is paid for, never what the order costs.
import { and, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/index";
import { orders, redemptions, walletPayments } from "../../db/schema";
import type { Tx } from "./cart";

export const COUPONS: Record<string, number> = { WELCOME500: 500, TWIGGY100: 100 };
const sum = (column: typeof redemptions.amount | typeof walletPayments.amount) => sql<number>`coalesce(sum(${column}), 0)`.mapWith(Number);

export async function balance(db: Db | Tx, userId: string) {
  const [added] = await db.select({ total: sum(redemptions.amount) }).from(redemptions).where(eq(redemptions.userId, userId));
  const [spent] = await db.select({ total: sum(walletPayments.amount) }).from(walletPayments)
    .innerJoin(orders, eq(orders.id, walletPayments.orderId))
    .where(and(eq(walletPayments.userId, userId), isNull(orders.cancelledAt)));
  return added.total - spent.total;
}

export async function redeem(db: Db, userId: string, typed: string) {
  const code = typed.trim().toUpperCase();
  const amount = Object.hasOwn(COUPONS, code) ? COUPONS[code] : undefined;
  if (!amount) return { ok: false as const, message: "That coupon does not exist." };
  const added = await db.insert(redemptions).values({ userId, code, amount }).onConflictDoNothing().returning();
  if (!added.length) return { ok: false as const, message: "You have already used that coupon." };
  return { ok: true as const, balance: await balance(db, userId) };
}
