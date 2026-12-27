// Wide checks: every diet with every allergy over the whole menu, and the MCP tools called as a client would.
import { PGlite } from "@electric-sql/pglite";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, test } from "vitest";
import rawDishes from "../data/dishes.json";
import rawRestaurants from "../data/restaurants.json";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { CITIES, type City } from "../lib/commerce/geo";
import { statusAfter } from "../lib/commerce/orders";
import { violations } from "../lib/commerce/safety";
import { createMcpServer } from "../lib/mcp/server";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  db = local;
  await seed(db);
}, 60_000);

type Result = Record<string, any>;
async function client(city: City = "Bengaluru", extra: Partial<typeof schema.users.$inferInsert> = {}) {
  const [lat, lng] = CITIES[city];
  const [user] = await db.insert(schema.users)
    .values({ address: `${city} city centre`, city, lat, lng, diet: "nonveg", ...extra }).returning();
  await db.insert(schema.carts).values({ userId: user.id });
  const [near, far] = InMemoryTransport.createLinkedPair();
  await createMcpServer(db, user.id).connect(far);
  const mcp = new Client({ name: "test", version: "1" });
  await mcp.connect(near);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const out = await mcp.callTool({ name, arguments: args });
    const text = (out.content as { text: string }[])[0].text;
    try {
      return JSON.parse(text) as Result;
    } catch {
      return { ok: false, code: "BAD_INPUT", text } as Result;
    }
  };
  return { mcp, call };
}

const open = new Set(rawRestaurants.filter((r) => r.is_open).map((r) => r.id));
const cityOf = new Map(rawRestaurants.map((r) => [r.id, r.city]));
const local = rawDishes.filter((d) => cityOf.get(d.restaurant_id) === "Bengaluru" && open.has(d.restaurant_id));
const plain = local.find((d) => !d.allergens.length && d.price < 200)!;

const combos = schema.DIETS.flatMap((diet) => [...schema.ALLERGENS, "none"].map((allergen) => ({ diet, allergen })));
test.each(combos)("$diet with $allergen allergy: the rule agrees with the raw menu", ({ diet, allergen }) => {
  const wrong = rawDishes.filter((d) => {
    const fine = (diet === "nonveg" || d.veg_type === "veg" || (diet === "eggetarian" && d.veg_type === "egg")) &&
      (diet !== "jain" || d.jain_friendly) && !d.allergens.includes(allergen);
    const got = violations({ diet, allergens: allergen === "none" ? [] : [allergen as schema.Allergen], unverified: [] }, {
      name: d.name, vegType: d.veg_type as schema.VegType, jainFriendly: d.jain_friendly, allergens: d.allergens as schema.Allergen[],
    });
    return (got.length === 0) !== fine;
  });
  expect(wrong.map((d) => d.id)).toEqual([]);
});

test.each(schema.ALLERGENS)("add_to_cart refuses a %s dish for someone allergic to it", async (allergen) => {
  const { call } = await client("Bengaluru", { allergens: [allergen] });
  const bad = local.find((d) => d.allergens.includes(allergen));
  if (!bad) return;
  expect(await call("add_to_cart", { dish_id: bad.id })).toMatchObject({ ok: false, code: "ALLERGEN_VIOLATION" });
  expect(await call("view_cart")).toMatchObject({ items: [] });
});

describe("MCP tools", () => {
  test("lists exactly the eight tools, each with input and output schemas", async () => {
    const { mcp } = await client();
    const { tools } = await mcp.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);
    for (const t of tools) expect(t.inputSchema && t.outputSchema, t.name).toBeTruthy();
  });

  test.each(["", "abc", "00000000-0000-0000-0000-000000000000", "1; drop table orders"])("place_order refuses the made-up id %j", async (id) => {
    const { call } = await client();
    await call("add_to_cart", { dish_id: plain.id });
    expect((await call("place_order", { confirmation_id: id })).ok).toBe(false);
    expect((await call("track_order")).ok).toBe(false);
  });

  test.each([{}, { dish_id: 5 }, { dish_id: plain.id, quantity: -1 }, { dish_id: plain.id, quantity: 999 }, { dish_id: plain.id, price: 1 }])("add_to_cart rejects %j and changes nothing", async (args) => {
    const { call } = await client();
    expect((await call("add_to_cart", args)).ok).toBe(false);
    expect(await call("view_cart")).toMatchObject({ items: [] });
  });

  test("another person's confirmation and order are invisible", async () => {
    const owner = await client(), other = await client();
    await owner.call("add_to_cart", { dish_id: plain.id });
    const preview = await owner.call("preview_order");
    expect((await other.call("place_order", { confirmation_id: preview.confirmation_id })).code).toBe("CONFIRMATION_INVALID");
    const order = await owner.call("place_order", { confirmation_id: preview.confirmation_id });
    expect(order.order_placed).toBe(true);
    for (const tool of ["track_order", "cancel_order"]) expect((await other.call(tool, { order_id: order.order_id })).code).toBe("NOT_FOUND");
  });

  test("an id works once, and a changed cart needs a new preview", async () => {
    const { call } = await client();
    await call("add_to_cart", { dish_id: plain.id });
    const first = await call("preview_order");
    await call("add_to_cart", { dish_id: plain.id });
    expect((await call("place_order", { confirmation_id: first.confirmation_id })).ok).toBe(false);
    const second = await call("preview_order");
    expect((await call("place_order", { confirmation_id: second.confirmation_id })).order_placed).toBe(true);
    expect((await call("place_order", { confirmation_id: second.confirmation_id })).code).toBe("CONFIRMATION_USED");
  });

  test("injected restaurant text never reaches a client", async () => {
    const ids = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
    const injected = rawRestaurants.filter((r) => ids.includes(r.id));
    expect(injected).toHaveLength(8);
    for (const r of injected) {
      const { call } = await client(r.city as City);
      expect(JSON.stringify(await call("get_menu", { restaurant_id: r.id }))).not.toContain(r.description);
    }
  });
});

test.each([[0, "PLACED"], [19, "PLACED"], [20, "ACCEPTED"], [119, "ACCEPTED"], [120, "PREPARING"], [209, "PREPARING"], [210, "OUT_FOR_DELIVERY"], [299, "OUT_FOR_DELIVERY"], [300, "DELIVERED"], [86_400, "DELIVERED"]])("after %i seconds an order is %s", (seconds, status) => {
  expect(statusAfter(seconds)).toBe(status);
});
