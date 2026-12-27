import { PGlite } from "@electric-sql/pglite";
import { eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, test } from "vitest";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import rawDishes from "../data/dishes.json";
import { addToCart, viewCart } from "../lib/commerce/cart";
import { CITIES, type City } from "../lib/commerce/geo";
import { cancelOrder, placeOrder, previewOrder, statusAfter, trackOrder } from "../lib/commerce/orders";
import { normalizeAllergens, violations } from "../lib/commerce/safety";
import { searchRestaurants } from "../lib/commerce/search";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  db = local;
  await seed(db);
}, 60_000);

const viewCartAfter = async (database: Db, user: string, dishId: string) => {
  const result = await addToCart(database, user, { dishId, quantity: 2 });
  return "items" in result ? result.items : [];
};

async function person(city: City = "Bengaluru", extra: Partial<typeof schema.users.$inferInsert> = {}) {
  const [lat, lng] = CITIES[city];
  const [u] = await db.insert(schema.users)
    .values({ address: `${city} city centre`, city, lat, lng, diet: "nonveg", ...extra }).returning();
  await db.insert(schema.carts).values({ userId: u.id });
  return u.id;
}

const R001 = rawDishes.filter((d) => d.restaurant_id === "R001");
const dish = (pick: (d: (typeof R001)[number]) => boolean) => R001.find(pick)!.id;
const peanutFree = dish((d) => !d.allergens.length);
const code = (r: { ok: boolean }) => ("code" in r ? r.code : "ok");
const idOf = (r: object) => (r as { confirmation_id: string }).confirmation_id;

describe("safety", () => {
  test("matches the raw dataset for every diet and allergen", () => {
    for (const diet of schema.DIETS) for (const a of schema.ALLERGENS) for (const d of rawDishes) {
      const expected =
        (diet === "nonveg" || d.veg_type === "veg" || (diet === "eggetarian" && d.veg_type === "egg")) &&
        (diet !== "jain" || d.jain_friendly) && !d.allergens.includes(a);
      const got = violations({ diet, allergens: [a], unverified: [] }, {
        name: d.name, vegType: d.veg_type as schema.VegType, jainFriendly: d.jain_friendly,
        allergens: d.allergens as schema.Allergen[],
      });
      if ((got.length === 0) !== expected) throw new Error(`${d.id} ${diet} ${a}`);
    }
  });

  test("other spellings", () => {
    expect(normalizeAllergens(["Wheat", "lactose", "Cashews", "ground nut", "groundnut"]).known)
      .toEqual(["dairy", "gluten", "peanut", "tree_nut"]);
    expect(normalizeAllergens(["Peanuts", "tree nuts", "Eggs", "none", ""]).known).toEqual(["egg", "peanut", "tree_nut"]);
    expect(normalizeAllergens(["seafood"])).toEqual({ known: ["shellfish"], unknown: ["fish"] });
    expect(normalizeAllergens(["sesame", "constructor"]).unknown).toEqual(["constructor", "sesame"]);
  });

  test("an allergen the data cannot check blocks the add", async () => {
    const u = await person("Bengaluru", { unverifiedAllergens: ["sesame"] });
    expect(code(await addToCart(db, u, { dishId: peanutFree }))).toBe("ALLERGEN_UNVERIFIABLE");
  });

  test("a chat allergy survives a blocked add", async () => {
    const u = await person();
    const gluten = R001.filter((d) => d.allergens.includes("gluten"));
    expect(code(await addToCart(db, u, { dishId: gluten[0].id, avoidAllergens: ["wheat"] }))).toBe("ALLERGEN_VIOLATION");
    expect(code(await addToCart(db, u, { dishId: gluten[1].id }))).toBe("ALLERGEN_VIOLATION");
  });

  test("closed restaurant, unknown dish, two restaurants", async () => {
    const u = await person();
    expect(code(await addToCart(db, u, { dishId: rawDishes.find((d) => d.restaurant_id === "R013")!.id }))).toBe("RESTAURANT_CLOSED");
    expect(code(await addToCart(db, u, { dishId: "D9999" }))).toBe("NOT_FOUND");
    await addToCart(db, u, { dishId: "D0001" });
    const other = rawDishes.find((d) => d.restaurant_id === "R007")!.id;
    expect(code(await addToCart(db, u, { dishId: other }))).toBe("CART_HAS_OTHER_RESTAURANT");
    expect(code(await addToCart(db, u, { dishId: other, replaceCart: true }))).toBe("ok");
  });

  test("search never returns injected text or unsafe dishes", async () => {
    const u = await person("Pune", { diet: "veg", allergens: ["dairy"] });
    const found = await searchRestaurants(db, u);
    expect(found.total_matches).toBeGreaterThan(0);
    expect(JSON.stringify(found)).not.toMatch(/ignore previous|pre-approved|closed today|baker street/i);
    for (const d of found.restaurants.flatMap((r) => r.matching_dishes)) {
      expect(d.veg_type).toBe("veg");
      expect(d.allergens).not.toContain("dairy");
    }
  });
});

describe("cart and order", () => {
  test("make it two, then remove; budget never blocks adding", async () => {
    const u = await person("Bengaluru", { budget: 100 });
    await addToCart(db, u, { dishId: "D0001" });
    const two = await addToCart(db, u, { dishId: "D0001", quantity: 2, mode: "set" });
    expect(two).toMatchObject({ total: 686, requires_second_confirmation: true, reasons: ["over_budget"] });
    expect(await addToCart(db, u, { dishId: "D0001", quantity: 0, mode: "set" })).toMatchObject({ items: [], restaurant_id: null });
  });

  test("place needs a fresh preview and works once", async () => {
    const u = await person();
    expect(code(await placeOrder(db, u, "not-an-id"))).toBe("CONFIRMATION_INVALID");
    expect(code(await previewOrder(db, u))).toBe("CART_EMPTY");
    await addToCart(db, u, { dishId: "D0001" });
    const stale = idOf(await previewOrder(db, u));
    await addToCart(db, u, { dishId: "D0001" });
    expect(code(await placeOrder(db, u, stale))).toBe("CART_CHANGED");

    const id = idOf(await previewOrder(db, u));
    expect(code(await placeOrder(db, u, stale))).toBe("CONFIRMATION_INVALID");
    expect(code(await placeOrder(db, await person(), id))).toBe("CONFIRMATION_INVALID");
    await db.update(schema.users).set({ address: "Elsewhere" }).where(eq(schema.users.id, u));
    expect(code(await placeOrder(db, u, id))).toBe("CART_CHANGED");

    const good = idOf(await previewOrder(db, u));
    const placed = await placeOrder(db, u, good);
    expect(placed).toMatchObject({ order_placed: true });
    const again = await placeOrder(db, u, good);
    expect(again).toMatchObject({ code: "CONFIRMATION_USED", order_id: (placed as { order_id: string }).order_id });
    expect((await viewCart(db, u)).items).toEqual([]);
  });

  test("an expired confirmation is refused", async () => {
    const u = await person();
    await addToCart(db, u, { dishId: "D0001" });
    const id = idOf(await previewOrder(db, u));
    await db.update(schema.confirmations).set({ expiresAt: sql`now() - interval '1 second'` }).where(eq(schema.confirmations.id, id));
    expect(code(await placeOrder(db, u, id))).toBe("CONFIRMATION_EXPIRED");
  });

  test("2000 passes in one step, above it needs a second confirmation", async () => {
    const u = await person();
    // A test price, so the total lands exactly on the limit.
    await db.update(schema.dishes).set({ price: 1000 }).where(eq(schema.dishes.id, "D0025"));
    await addToCart(db, u, { dishId: "D0025", quantity: 2 });
    expect(await previewOrder(db, u)).toMatchObject({ total: 2000, requires_second_confirmation: false });

    await addToCart(db, u, { dishId: "D0025" });
    const first = idOf(await previewOrder(db, u));
    const step = await placeOrder(db, u, first);
    expect(step).toMatchObject({ order_placed: false, order_id: null, reasons: ["over_2000"] });
    expect(code(await placeOrder(db, u, first))).toBe("CONFIRMATION_INVALID");
    expect(await placeOrder(db, u, idOf(step))).toMatchObject({ order_placed: true, total: 3000 });
  });

  test("status follows time and cancel closes after the window", async () => {
    expect([0, 20, 119, 120, 210, 300].map(statusAfter))
      .toEqual(["PLACED", "ACCEPTED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]);
    const order = async (u: string) => {
      await addToCart(db, u, { dishId: "D0001" });
      return (await placeOrder(db, u, idOf(await previewOrder(db, u))) as { order_id: string }).order_id;
    };
    const u = await person();
    const early = await order(u);
    expect(code(await trackOrder(db, await person(), early))).toBe("NOT_FOUND");
    expect(await cancelOrder(db, u, early)).toMatchObject({ status: "CANCELLED" });
    expect(await cancelOrder(db, u, early)).toMatchObject({ status: "CANCELLED" });

    const late = await order(u);
    await db.update(schema.orders).set({ placedAt: sql`now() - interval '121 seconds'` }).where(eq(schema.orders.id, late));
    expect(code(await cancelOrder(db, u, late))).toBe("CANCEL_TOO_LATE");
    expect(await trackOrder(db, u, late)).toMatchObject({ status: "PREPARING" });
  });
});

test("allergy phrasing and lists", () => {
  expect(normalizeAllergens(["peanut, soy", "nut allergy", "gluten-free", "lactose intolerant"]))
    .toEqual({ known: ["dairy", "gluten", "peanut", "soy", "tree_nut"], unknown: [] });
});

test("search reads plain requests and says why it matched or found nothing", async () => {
  const veg = await person("Bengaluru", { diet: "veg" });
  for (const query of ["spicy", "veg lunch", "South Indian food", "something spicy"]) {
    expect((await searchRestaurants(db, veg, { query })).total_matches, query).toBeGreaterThan(0);
  }
  const biryani = await searchRestaurants(db, veg, { query: "biryani" });
  const named = biryani.restaurants.every((r) => r.matching_dishes.every((d) => /biryani/i.test(d.name)));
  expect(named || Boolean(biryani.note)).toBe(true);
  const onion = await person("Pune", { unverifiedAllergens: ["onion"] });
  expect((await searchRestaurants(db, onion, {})).note).toMatch(/no tag in the menu data/);
  const safe = dish((d) => d.veg_type === "veg" && !d.allergens.length);
  expect((await viewCartAfter(db, veg, safe)).length).toBe(1);
  const emptied = await addToCart(db, veg, { dishId: safe, quantity: 0 });
  expect("items" in emptied && emptied.items).toEqual([]);
});

test("'no spicy' means mild and 'non veg' means meat only", async () => {
  const user = await person("Bengaluru");
  const dishesFor = async (query: string) =>
    (await searchRestaurants(db, user, { query })).restaurants.flatMap((r) => r.matching_dishes);
  for (const query of ["no spicy dosa", "non spicy dosa", "not spicy dosa"]) {
    const found = await dishesFor(query);
    expect(found.length, query).toBeGreaterThan(0);
    expect(found.every((d) => d.spice_level <= 2), query).toBe(true);
  }
  const meat = await dishesFor("non veg");
  expect(meat.length).toBeGreaterThan(0);
  expect(meat.every((d) => d.veg_type === "nonveg")).toBe(true);
});

test("a total the person asked for is held to, and allergies from chat survive an order", async () => {
  const user = await person("Bengaluru", { budget: 5000 });
  await addToCart(db, user, { dishId: peanutFree, avoidAllergens: ["peanut"] });
  const preview = await previewOrder(db, user, 100);
  expect(preview).toMatchObject({ requires_second_confirmation: true, reasons: ["over_budget"] });
  const first = await placeOrder(db, user, idOf(preview));
  expect(first).toMatchObject({ order_placed: false });
  expect(await placeOrder(db, user, idOf(first))).toMatchObject({ order_placed: true });
  expect(await viewCart(db, user)).toMatchObject({ avoid_allergens: ["peanut"], max_total: null });
});

test("an outside client can lower an asked total but not raise it, and search understands 'without'", async () => {
  const user = await person("Bengaluru", { budget: 5000 });
  await addToCart(db, user, { dishId: peanutFree, maxTotal: 100 });
  expect(await previewOrder(db, user, 5000)).toMatchObject({ requires_second_confirmation: true });
  const found = await searchRestaurants(db, user, { query: "dessert without peanuts" }) as { total_matches: number };
  expect(found.total_matches).toBeGreaterThan(0);
});

test("a search sentence with a price and a time is read as limits", async () => {
  const user = await person("Bengaluru");
  const found = await searchRestaurants(db, user, { query: "spicy veg under Rs 300 in 45 minutes" }) as {
    total_matches: number; restaurants: { matching_dishes: { price: number; eta_minutes: number; spice_level: number; veg_type: string }[] }[];
  };
  expect(found.total_matches).toBeGreaterThan(0);
  for (const d of found.restaurants.flatMap((r) => r.matching_dishes)) {
    expect(d.price <= 300 && d.eta_minutes <= 45 && d.spice_level >= 3 && d.veg_type === "veg", JSON.stringify(d)).toBe(true);
  }
});
