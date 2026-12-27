import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { sql } from "drizzle-orm";
import { expect, test } from "vitest";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { createUser } from "../lib/auth";
import { addToCart } from "../lib/commerce/cart";
import { cancelOrder, placeOrder, previewOrder, usualOrder } from "../lib/commerce/orders";

test("the usual is the most repeated basket, never a cancelled one", async () => {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "db/migrations" });
  await seed(db);
  const user = await createUser(db, { address: "Bengaluru city centre", city: "Bengaluru", lat: 12.9716, lng: 77.5946, diet: "nonveg" });
  expect(await usualOrder(db, user.id)).toBeUndefined();

  const { rows } = await db.execute(sql`select d.id from dishes d join restaurants r on r.id = d.restaurant_id
    where r.city = 'Bengaluru' and r.is_open order by r.id, d.id limit 2`);
  const [a, b] = rows.map((r) => r.id as string);
  const order = async (dishId: string) => {
    await addToCart(db, user.id, { dishId, quantity: 1 });
    const preview = await previewOrder(db, user.id);
    if (!preview.ok) throw new Error(preview.code);
    const placed = await placeOrder(db, user.id, preview.confirmation_id);
    if (!placed.ok || !placed.order_id) throw new Error("not placed");
    return placed.order_id;
  };

  await order(a);
  await order(a);
  await order(b);
  expect(await usualOrder(db, user.id)).toMatchObject({ times: 2, items: [{ dish_id: a, quantity: 1 }] });

  const cancelled = await order(b);
  await cancelOrder(db, user.id, cancelled);
  expect((await usualOrder(db, user.id))?.items[0].dish_id).toBe(a);
}, 120_000);
