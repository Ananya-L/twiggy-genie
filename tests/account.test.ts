import { PGlite } from "@electric-sql/pglite";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, expect, test } from "vitest";
import rawDishes from "../data/dishes.json";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { createUser } from "../lib/auth";
import { activity, listAddresses, rateOrder, ratingOf, removeAddress, saveAddress, useAddress } from "../lib/commerce/account";
import { addToCart } from "../lib/commerce/cart";
import { CITIES } from "../lib/commerce/geo";
import { balance, redeem } from "../lib/commerce/wallet";
import { cancelOrder, placeOrder, previewOrder, trackOrder } from "../lib/commerce/orders";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  db = local;
  await seed(db);
}, 60_000);

const dish = rawDishes.find((d) => d.restaurant_id === "R001" && !d.allergens.length)!.id;
async function person() {
  const [lat, lng] = CITIES.Bengaluru;
  return (await createUser(db, { address: "Old place", city: "Bengaluru", lat, lng, diet: "nonveg" })).id;
}
async function order(user: string) {
  await addToCart(db, user, { dishId: dish });
  const preview = await previewOrder(db, user) as { confirmation_id: string };
  return (await placeOrder(db, user, preview.confirmation_id) as { order_id: string }).order_id;
}

test("placing and cancelling are recorded, for that person only", async () => {
  const me = await person(), other = await person();
  await cancelOrder(db, me, await order(me));
  expect((await activity(db, me)).map((e) => e.action).sort()).toEqual(["Order cancelled", "Order placed"]);
  expect(await activity(db, other)).toEqual([]);
});

test("only your own delivered order can be rated", async () => {
  const me = await person(), other = await person();
  const id = await order(me);
  expect(await rateOrder(db, me, id, 5)).toMatchObject({ ok: false });
  await db.update(schema.orders).set({ placedAt: sql`now() - interval '1 hour'` }).where(sql`id = ${id}`);
  expect(await rateOrder(db, other, id, 1)).toMatchObject({ ok: false });
  await rateOrder(db, me, id, 4);
  await rateOrder(db, me, id, 5);
  expect(await ratingOf(db, me, id)).toBe(5);
  expect(await ratingOf(db, other, id)).toBeNull();
});

test("saved addresses: five at most, mine only, and switching makes an old preview stale", async () => {
  const me = await person(), other = await person();
  for (let i = 1; i <= 5; i++) expect(await saveAddress(db, me, { label: `A${i}`, address: "Street", city: "bombay" })).toMatchObject({ ok: true });
  expect(await saveAddress(db, me, { label: "A6", address: "Street", city: "Pune" })).toMatchObject({ ok: false });
  expect(await saveAddress(db, other, { label: "X", address: "Street", city: "Paris" })).toMatchObject({ ok: false });
  const [first] = await listAddresses(db, me);
  expect(await useAddress(db, other, first.id)).toMatchObject({ ok: false });
  await removeAddress(db, other, first.id);
  expect(await listAddresses(db, me)).toHaveLength(5);
  await addToCart(db, me, { dishId: dish });
  const preview = await previewOrder(db, me) as { confirmation_id: string };
  expect(await useAddress(db, me, first.id)).toMatchObject({ ok: true });
  expect(await placeOrder(db, me, preview.confirmation_id)).toMatchObject({ ok: false });
});

test("a booked order waits as SCHEDULED and can still be cancelled", async () => {
  const me = await person();
  await addToCart(db, me, { dishId: dish });
  const preview = await previewOrder(db, me) as { confirmation_id: string };
  const { order_id } = await placeOrder(db, me, preview.confirmation_id, 60) as { order_id: string };
  expect(await trackOrder(db, me, order_id)).toMatchObject({ status: "SCHEDULED" });
  expect(await cancelOrder(db, me, order_id)).toMatchObject({ status: "CANCELLED" });
});

test("wallet: a coupon works once, too little money places nothing, cancelling gives it back", async () => {
  const me = await person();
  const place = async () => {
    await addToCart(db, me, { dishId: dish, quantity: 1, mode: "set" });
    const preview = await previewOrder(db, me) as { confirmation_id: string; total: number };
    return { total: preview.total, result: await placeOrder(db, me, preview.confirmation_id, 0, true) as { ok: boolean; order_id?: string } };
  };
  expect((await place()).result.ok).toBe(false);
  expect(await activity(db, me)).toEqual([]);
  expect(await redeem(db, me, "nonsense")).toMatchObject({ ok: false });
  expect(await redeem(db, me, "constructor")).toMatchObject({ ok: false });
  expect(await redeem(db, me, " welcome500 ")).toMatchObject({ ok: true, balance: 500 });
  expect(await redeem(db, me, "WELCOME500")).toMatchObject({ ok: false });
  const { total, result } = await place();
  expect(result.ok).toBe(true);
  expect(await balance(db, me)).toBe(500 - total);
  await cancelOrder(db, me, result.order_id!);
  expect(await balance(db, me)).toBe(500);
});
