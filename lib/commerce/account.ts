// Activity record, order ratings and saved addresses. Only the web session reaches these.
import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/index";
import { addresses, events, ratings, users } from "../../db/schema";
import { lockCart, type Tx } from "./cart";
import { CITIES, parseCity } from "./geo";
import { trackOrder } from "./orders";

export const MAX_ADDRESSES = 5;
const isUuid = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const no = (message: string) => ({ ok: false as const, message });

export const record = (db: Db | Tx, userId: string, action: string, detail: string) =>
  db.insert(events).values({ userId, action, detail });

export const activity = (db: Db, userId: string) =>
  db.select({ action: events.action, detail: events.detail, at: events.at }).from(events)
    .where(eq(events.userId, userId)).orderBy(desc(events.at)).limit(50);

export async function rateOrder(db: Db, userId: string, orderId: string, stars: number) {
  const order = await trackOrder(db, userId, orderId);
  if (!order.ok) return no("No such order.");
  if (order.status !== "DELIVERED") return no("You can rate an order once it is delivered.");
  await db.insert(ratings).values({ orderId, stars }).onConflictDoUpdate({ target: ratings.orderId, set: { stars } });
  return { ok: true as const, stars };
}

export async function ratingOf(db: Db, userId: string, orderId: string) {
  if (!(await trackOrder(db, userId, orderId)).ok) return null;
  const [row] = await db.select({ stars: ratings.stars }).from(ratings).where(eq(ratings.orderId, orderId));
  return row?.stars ?? null;
}

export const listAddresses = (db: Db, userId: string) =>
  db.select({ id: addresses.id, label: addresses.label, address: addresses.address, city: addresses.city })
    .from(addresses).where(eq(addresses.userId, userId)).orderBy(asc(addresses.label));

export function saveAddress(db: Db, userId: string, entry: { label: string; address: string; city: string }) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    const city = parseCity(entry.city);
    if (!city) return no("We do not deliver in that city.");
    const [{ count }] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(addresses).where(eq(addresses.userId, userId));
    if (count >= MAX_ADDRESSES) return no(`You can save ${MAX_ADDRESSES} addresses. Remove one first.`);
    await tx.insert(addresses).values({ userId, label: entry.label, address: entry.address, city });
    return { ok: true as const };
  });
}

/** Makes a saved address the delivery address. An open preview goes stale, so it must be previewed again. */
export function useAddress(db: Db, userId: string, id: string) {
  return db.transaction(async (tx) => {
    await lockCart(tx, userId);
    if (!isUuid(id)) return no("No such address.");
    const [entry] = await tx.select().from(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, userId)));
    const city = entry && parseCity(entry.city);
    if (!city) return no("No such address.");
    const [lat, lng] = CITIES[city];
    await tx.update(users).set({ address: entry.address, city, lat, lng }).where(eq(users.id, userId));
    await record(tx, userId, "Delivery address changed", `${entry.label}: ${city}`);
    return { ok: true as const };
  });
}

export async function removeAddress(db: Db, userId: string, id: string) {
  if (isUuid(id)) await db.delete(addresses).where(and(eq(addresses.id, id), eq(addresses.userId, userId)));
  return { ok: true as const };
}
