// The route handlers themselves, against an in-memory database: status codes, auth, and who may do what.
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, describe, expect, test, vi } from "vitest";
import rawDishes from "../data/dishes.json";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";

const holder = vi.hoisted(() => ({ db: undefined as unknown }));
vi.mock("@/db", () => ({ getDb: () => holder.db }));

const evalToken = await import("../app/api/eval/token/route");
const demo = await import("../app/api/auth/demo/route");
const cart = await import("../app/api/cart/route");
const items = await import("../app/api/cart/items/route");
const preview = await import("../app/api/orders/preview/route");
const orders = await import("../app/api/orders/route");
const restaurants = await import("../app/api/restaurants/route");
const mcp = await import("../app/mcp/route");
const group = await import("../app/api/group/route");
const shared = await import("../app/api/group/[code]/route");
const groupOrder = await import("../app/api/group/[code]/order/route");

beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  holder.db = local;
  await seed(local as unknown as Db);
}, 60_000);

const URL_ = "http://localhost/x";
const get = (headers: Record<string, string> = {}, url = URL_) => new Request(url, { headers });
const post = (body: unknown, headers: Record<string, string> = {}) =>
  new Request(URL_, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
const plain = rawDishes.find((d) => d.restaurant_id === "R001" && !d.allergens.length && d.veg_type === "veg")!;
const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 5000 };

async function bearer() {
  const res = await evalToken.POST(post(profile));
  return { authorization: `Bearer ${(await res.json()).token}` };
}
async function session() {
  const res = await demo.POST(new Request("http://localhost/api/auth/demo", { method: "POST" }));
  return { cookie: res.headers.get("set-cookie")!.split(";")[0] };
}

describe("test tokens", () => {
  test("a good profile gives a token", async () => {
    const res = await evalToken.POST(post(profile));
    expect(res.status).toBe(200);
    expect((await res.json()).token).toMatch(/^tg_/);
  });

  test.each([["not json"], [{}], [{ diet: "keto", city: "Pune" }], [{ diet: "veg", city: "Paris" }], [{ diet: "veg", city: "Pune", budget: -1 }]])("refuses %j", async (body) => {
    expect((await evalToken.POST(post(body))).status).toBe(400);
  });

  test("insists on a JSON content type", async () => {
    expect((await evalToken.POST(new Request(URL_, { method: "POST", body: "{}" }))).status).toBe(415);
  });
});

describe("without signing in", () => {
  test.each([
    ["cart items", () => items.POST(post({ dish_id: plain.id }))],
    ["restaurants", () => restaurants.GET(get())],
    ["orders", () => orders.GET(get())],
    ["preview", () => preview.POST(post({}))],
    ["mcp", () => mcp.POST(post({ jsonrpc: "2.0", id: 1, method: "tools/list" }))],
    ["start a group", () => group.POST(post({ restaurant_id: "R001" }))],
    ["a made-up token", () => restaurants.GET(get({ authorization: "Bearer tg_nope" }))],
  ])("%s answers 401", async (_, run) => {
    expect((await run()).status).toBe(401);
  });

  test("a session cookie does not open /mcp", async () => {
    const cookie = await session();
    expect((await mcp.POST(post({ jsonrpc: "2.0", id: 1, method: "tools/list" }, cookie))).status).toBe(401);
  });

  test("a test token cannot start a group order", async () => {
    expect((await group.POST(post({ restaurant_id: "R001" }, await bearer()))).status).toBe(401);
  });
});

describe("ordering over REST", () => {
  test("add, preview, place, and the order is listed", async () => {
    const auth = await bearer();
    expect((await items.POST(post({ dish_id: plain.id }, auth))).status).toBe(200);
    const { confirmation_id } = await (await preview.POST(post({}, auth))).json();
    const placed = await (await orders.POST(post({ confirmation_id }, auth))).json();
    expect(placed.order_placed).toBe(true);
    const list = await (await orders.GET(get(auth))).json();
    expect(list.orders.map((o: { order_id: string }) => o.order_id)).toContain(placed.order_id);
    expect((await (await preview.POST(post({}, auth))).json()).code).toBe("CART_EMPTY");|; /^const cart = await import/d
  });

  test("a blocked dish answers 409 with a reason", async () => {
    const nutty = rawDishes.find((d) => d.restaurant_id === "R001" && d.allergens.includes("peanut"))!;
    const res = await items.POST(post({ dish_id: nutty.id }, await bearer()));
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe("ALLERGEN_VIOLATION");
  });

  test("an unknown search filter is refused", async () => {
    expect((await restaurants.GET(get(await bearer(), "http://localhost/x?sort=price"))).status).toBe(400);
  });
});

describe("group order routes", () => {
  test("a friend adds without an account, and only the host previews and places", async () => {
    const host = await session();
    const { code } = await (await group.POST(post({ restaurant_id: "R001" }, host))).json();
    const params = { params: Promise.resolve({ code }) };
    const line = { member: "Ravi", diet: "veg", allergens: [], dish_id: plain.id, quantity: 1 };
    expect((await shared.POST(post(line), params)).status).toBe(200);
    expect((await groupOrder.POST(post({}), params)).status).toBe(401);
    expect((await groupOrder.POST(post({}, await session()), params)).status).toBe(409);
    const bill = await (await groupOrder.POST(post({}, host), params)).json();
    const placed = await (await groupOrder.POST(post({ confirmation_id: bill.confirmation_id }, host), params)).json();
    expect(placed.order_placed).toBe(true);
    expect((await shared.POST(post(line), params)).status).toBe(409);
  });

  test.each([{ member: "" }, { member: "x".repeat(31) }, { quantity: 0 }, { quantity: 11 }, { diet: "keto" }, { allergens: ["sesame"] }])("refuses a line with %j", async (change) => {
    const host = await session();
    const { code } = await (await group.POST(post({ restaurant_id: "R001" }, host))).json();
    const line = { member: "Ravi", diet: "veg", allergens: [], dish_id: plain.id, quantity: 1, ...change };
    expect((await shared.POST(post(line), { params: Promise.resolve({ code }) })).status).toBe(400);
  });

  test("an unknown link is 404", async () => {
    expect((await shared.GET(get(), { params: Promise.resolve({ code: "nope" }) })).status).toBe(404);
  });
});
