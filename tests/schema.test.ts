import { PGlite } from "@electric-sql/pglite";
import { count } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { expect, test } from "vitest";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";

test("migration applies, seed is idempotent, cart cannot mix restaurants", async () => {
  const db = drizzle(new PGlite(), { schema });
  await migrate(db, { migrationsFolder: "db/migrations" });
  await seed(db);
  await seed(db);
  expect((await db.select({ n: count() }).from(schema.restaurants))[0].n).toBe(120);
  expect((await db.select({ n: count() }).from(schema.dishes))[0].n).toBe(3000);

  const [user] = await db.insert(schema.users)
    .values({ address: "Pune city centre", city: "Pune", lat: 18.52, lng: 73.86, diet: "veg" })
    .returning();
  await db.insert(schema.carts).values({ userId: user.id, restaurantId: "R001" });
  const add = (dishId: string, restaurantId: string) =>
    db.insert(schema.cartItems).values({ userId: user.id, dishId, restaurantId, quantity: 1 });
  await add("D0001", "R001");
  await expect(add("D0026", "R002")).rejects.toThrow(); // other restaurant than the cart
  await expect(add("D0026", "R001")).rejects.toThrow(); // dish does not belong to R001
}, 60_000);
