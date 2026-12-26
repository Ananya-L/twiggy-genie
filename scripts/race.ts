// Races that PGlite cannot show (it has one connection). Run: npm run test:race
import assert from "node:assert/strict";
import { count, eq } from "drizzle-orm";
import { getDb } from "../db/index";
import { carts, dishes, orders, restaurants, users } from "../db/schema";
import { addToCart } from "../lib/commerce/cart";
import { getMenu } from "../lib/commerce/search";
import { placeOrder, previewOrder } from "../lib/commerce/orders";

const db = getDb();
const [r] = await db.select({ n: count() }).from(restaurants);
const [d] = await db.select({ n: count() }).from(dishes);
assert.deepEqual([r.n, d.n], [120, 3000]);

const made: string[] = [];
async function ready() {
  const [u] = await db.insert(users)
    .values({ address: "Bengaluru city centre", city: "Bengaluru", lat: 12.9716, lng: 77.5946, diet: "nonveg" }).returning();
  made.push(u.id);
  await db.insert(carts).values({ userId: u.id });
  await addToCart(db, u.id, { dishId: "D0001" });
  const preview = await previewOrder(db, u.id);
  assert(preview.ok);
  return { user: u.id, id: preview.confirmation_id };
}
const placed = async (user: string) => (await db.select().from(orders).where(eq(orders.userId, user))).length;

try {
  for (let i = 0; i < 5; i++) {
    const a = await ready();
    const both = await Promise.all([placeOrder(db, a.user, a.id), placeOrder(db, a.user, a.id)]);
    assert.equal(both.filter((x) => x.ok).length, 1);
    assert.equal(await placed(a.user), 1);

    const b = await ready();
    const [order] = await Promise.all([placeOrder(db, b.user, b.id), addToCart(db, b.user, { dishId: "D0001" })]);
    assert.equal(await placed(b.user), order.ok ? 1 : 0);
  }
  const menu = await getMenu(db, made[0], "R001");
  assert(menu.ok && menu.dishes.length === 25);
  console.log("race checks passed: 10 races, menu ok");
} finally {
  for (const id of made) {
    await db.delete(orders).where(eq(orders.userId, id));
    await db.delete(users).where(eq(users.id, id));
  }
}
process.exit(0);
