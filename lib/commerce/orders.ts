import { and, desc, eq, isNull, sql } from "drizzle-orm";
import type { Db } from "../../db/index";
import { cartItems, carts, confirmations, events, orderItems, orders, restaurants, walletPayments } from "../../db/schema";
import { balance } from "./wallet";
import { lockCart, readCart, saveLimit, type Tx } from "./cart";
import { fail } from "./result";

const CONFIRMATION_MINUTES = 10;
export const CANCEL_SECONDS = 120;
const TIMELINE = [["PLACED", 0], ["ACCEPTED", 20], ["PREPARING", CANCEL_SECONDS], ["OUT_FOR_DELIVERY", 210], ["DELIVERED", 300]] as const;
export type Status = (typeof TIMELINE)[number][0] | "SCHEDULED" | "CANCELLED";
/** The furthest ahead an order can be booked. */
export const MAX_LATER_MINUTES = 24 * 60;

// A booked order is one whose start time is still ahead, so no job has to wake it.
export const statusAfter = (seconds: number): Status =>
  seconds < 0 ? "SCHEDULED" : [...TIMELINE].reverse().find(([, from]) => seconds >= from)![0];

const isUuid = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export async function closeOpen(tx: Tx, userId: string) {
  await tx.update(confirmations).set({ closedAt: sql`now()` })
    .where(and(eq(confirmations.userId, userId), isNull(confirmations.closedAt)));
}

export async function issue(tx: Tx, userId: string, fingerprint: string, total: number, stage: 1 | 2) {
  await closeOpen(tx, userId);
  const [row] = await tx.insert(confirmations).values({
    userId, fingerprint, total, stage, expiresAt: sql`now() + make_interval(mins => ${CONFIRMATION_MINUTES})`,
  }).returning();
  return row;
}

/** The person said no: the waiting preview can no longer be placed, by anyone. */
export function dropPreview(db: Db, userId: string) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    await closeOpen(tx, userId);
  });
}

export function previewOrder(db: Db, userId: string, maxTotal?: number) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    if (maxTotal) await saveLimit(tx, userId, maxTotal);
    const cart = await readCart(tx, userId);
    if (!cart.items.length || !cart.restaurant) return fail("CART_EMPTY");
    if (cart.problems.length) return fail(cart.problems[0].code, { reasons: cart.problems.flatMap((p) => p.reasons) });
    const confirmation = await issue(tx, userId, cart.fingerprint, cart.total, 1);
    return {
      ok: true as const,
      confirmation_id: confirmation.id,
      expires_at: confirmation.expiresAt.toISOString(),
      restaurant_id: cart.restaurant.id,
      restaurant_name: cart.restaurant.name,
      items: cart.items,
      total: cart.total,
      eta_minutes: cart.eta!,
      address: cart.user.address,
      requires_second_confirmation: cart.secondReasons.length > 0,
      reasons: cart.secondReasons,
    };
  });
}

export function placeOrder(db: Db, userId: string, confirmationId: string, laterMinutes = 0, useWallet = false) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    if (!isUuid(confirmationId)) return fail("CONFIRMATION_INVALID");
    const [confirmation] = await tx.select({
      stage: confirmations.stage, fingerprint: confirmations.fingerprint, closedAt: confirmations.closedAt,
      expired: sql<boolean>`${confirmations.expiresAt} <= now()`,
    }).from(confirmations).where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, userId)));
    if (!confirmation) return fail("CONFIRMATION_INVALID");
    if (confirmation.closedAt) {
      const [done] = await tx.select({ id: orders.id }).from(orders).where(eq(orders.confirmationId, confirmationId));
      return done ? fail("CONFIRMATION_USED", { order_id: done.id }) : fail("CONFIRMATION_INVALID");
    }
    if (confirmation.expired) return fail("CONFIRMATION_EXPIRED");

    const cart = await readCart(tx, userId);
    if (!cart.restaurant || cart.fingerprint !== confirmation.fingerprint) return fail("CART_CHANGED");
    if (cart.problems.length) return fail(cart.problems[0].code, { reasons: cart.problems.flatMap((p) => p.reasons) });

    if (confirmation.stage === 1 && cart.secondReasons.length) {
      const next = await issue(tx, userId, cart.fingerprint, cart.total, 2);
      return {
        ok: true as const,
        status: "needs_second_confirmation" as const,
        order_placed: false,
        order_id: null,
        confirmation_id: next.id,
        reasons: cart.secondReasons,
        total: cart.total,
        message: "No order was placed. Ask the user and wait for a new yes before calling place_order again.",
      };
    }

    await closeOpen(tx, userId);
    if (useWallet && (await balance(tx, userId)) < cart.total) {
      return { ok: false as const, code: "INVALID_CONFIRMATION" as const, message: "Not enough money in the wallet. Nothing was ordered." };
    }
    const [order] = await tx.insert(orders).values({
      userId, confirmationId, restaurantId: cart.restaurant.id, address: cart.user.address,
      total: cart.total, etaMinutes: cart.eta!,
      ...(laterMinutes > 0 ? { placedAt: sql`now() + make_interval(mins => ${Math.min(Math.floor(laterMinutes), MAX_LATER_MINUTES)})` } : {}),
    }).returning();
    await tx.insert(orderItems).values(cart.items.map((i) => ({
      orderId: order.id, dishId: i.dish_id, name: i.name, unitPrice: i.unit_price, quantity: i.quantity,
    })));
    if (useWallet) await tx.insert(walletPayments).values({ orderId: order.id, userId, amount: cart.total });
    await tx.delete(cartItems).where(eq(cartItems.userId, userId));
    await tx.insert(events).values({ userId, action: "Order placed", detail: `${cart.restaurant.name}, Rs ${order.total}` });
    // Allergies said in chat stay after the order. Saving the profile is what clears them.
    await tx.update(carts).set({ restaurantId: null, maxTotal: null }).where(eq(carts.userId, userId));
    return {
      ok: true as const,
      status: "placed" as const,
      order_placed: true,
      order_id: order.id,
      confirmation_id: null,
      reasons: [],
      total: order.total,
      message: "Order placed.",
    };
  });
}

/** Without an id, the latest order. Another user's order looks exactly like a missing one. */
export async function trackOrder(db: Db | Tx, userId: string, orderId?: string) {
  if (orderId !== undefined && !isUuid(orderId)) return fail("NOT_FOUND");
  const [found] = await db.select({
    order: orders,
    restaurantName: restaurants.name,
    seconds: sql<number>`extract(epoch from now() - ${orders.placedAt})`.mapWith(Number),
  }).from(orders).innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), orderId ? eq(orders.id, orderId) : undefined))
    .orderBy(desc(orders.placedAt)).limit(1);
  if (!found) return fail("NOT_FOUND");
  const { order, restaurantName, seconds } = found;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, order.id));
  return {
    ok: true as const,
    order_id: order.id,
    status: order.cancelledAt ? ("CANCELLED" as const) : statusAfter(seconds),
    restaurant_id: order.restaurantId,
    restaurant_name: restaurantName,
    items: items.map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity, unit_price: i.unitPrice })),
    total: order.total,
    eta_minutes: order.etaMinutes,
    address: order.address,
    placed_at: order.placedAt.toISOString(),
  };
}

/** The basket this user ordered most often (ties go to the latest). Cancelled orders do not count. */
export async function usualOrder(db: Db, userId: string) {
  const rows = await db.select({
    orderId: orders.id, restaurantName: restaurants.name,
    dishId: orderItems.dishId, name: orderItems.name, quantity: orderItems.quantity,
  }).from(orders)
    .innerJoin(orderItems, eq(orderItems.orderId, orders.id))
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId))
    .where(and(eq(orders.userId, userId), isNull(orders.cancelledAt)))
    .orderBy(desc(orders.placedAt), orderItems.dishId).limit(200);
  const baskets = Map.groupBy(rows, (r) => r.orderId);
  const times = Map.groupBy(baskets.values(), (items) => items.map((i) => `${i.dishId}x${i.quantity}`).join());
  // Map keeps newest-first order and sort is stable, so a tie keeps the latest basket.
  const [best] = [...times.values()].sort((a, b) => b.length - a.length);
  if (!best) return undefined;
  return {
    restaurant_name: best[0][0].restaurantName,
    items: best[0].map((i) => ({ dish_id: i.dishId, name: i.name, quantity: i.quantity })),
    times: best.length,
  };
}

/** This user's latest orders, newest first. */
export async function listOrders(db: Db, userId: string) {
  const ids = await db.select({ id: orders.id }).from(orders).where(eq(orders.userId, userId))
    .orderBy(desc(orders.placedAt)).limit(20);
  const found = await Promise.all(ids.map((o) => trackOrder(db, userId, o.id)));
  return { ok: true as const, orders: found.filter((o) => o.ok) };
}

export async function cancelOrder(db: Db, userId: string, orderId: string) {
  if (!isUuid(orderId)) return fail("NOT_FOUND");
  // The time limit is part of the update, so a slow request cannot cancel late.
  const cancelled = await db.update(orders).set({ cancelledAt: sql`now()` }).where(and(
    eq(orders.id, orderId), eq(orders.userId, userId), isNull(orders.cancelledAt),
    sql`${orders.placedAt} > now() - make_interval(secs => ${CANCEL_SECONDS})`,
  )).returning({ total: orders.total });
  if (cancelled.length) await db.insert(events).values({ userId, action: "Order cancelled", detail: `Rs ${cancelled[0].total}` });
  const order = await trackOrder(db, userId, orderId);
  if (order.ok && order.status !== "CANCELLED") return fail("CANCEL_TOO_LATE", { order_id: orderId });
  return order;
}
