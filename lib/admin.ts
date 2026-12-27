// Read-only totals for whoever holds ADMIN_KEY. No names, addresses or emails leave the database here.
import { createHash, timingSafeEqual } from "node:crypto";
import { desc, eq, isNotNull, sql } from "drizzle-orm";
import type { Db } from "../db/index";
import { orders, restaurants, users } from "../db/schema";

const hash = (value: string) => createHash("sha256").update(value).digest();
export const isAdmin = (given: string) => {
  const key = process.env.ADMIN_KEY;
  return Boolean(key && key.length >= 16 && timingSafeEqual(hash(given), hash(key)));
};

const count = sql<number>`count(*)`.mapWith(Number);
const money = sql<number>`coalesce(sum(${orders.total}), 0)`.mapWith(Number);

export async function stats(db: Db) {
  const [people] = await db.select({ count }).from(users);
  const [all] = await db.select({ count, money }).from(orders);
  const [cancelled] = await db.select({ count, money }).from(orders).where(isNotNull(orders.cancelledAt));
  const byCity = await db.select({ name: restaurants.city, count, money }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId)).groupBy(restaurants.city).orderBy(desc(count));
  const top = await db.select({ name: restaurants.name, count, money }).from(orders)
    .innerJoin(restaurants, eq(restaurants.id, orders.restaurantId)).groupBy(restaurants.id, restaurants.name).orderBy(desc(count)).limit(5);
  return { users: people.count, orders: all.count, cancelled: cancelled.count, sales: all.money - cancelled.money, byCity, top };
}
