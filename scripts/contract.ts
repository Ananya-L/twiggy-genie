// Acts like the grader, against a running app: npm run test:contract -- https://your-app
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishes from "../data/dishes.json";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(base + path, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

async function token(profile: object) {
  const res = await post("/api/eval/token", profile);
  assert.equal(res.status, 200, await res.clone().text());
  return ((await res.json()) as { token: string }).token;
}

async function connect(bearer: string) {
  const client = new Client({ name: "contract", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
    requestInit: { headers: { authorization: `Bearer ${bearer}` } },
  }));
  await client.listTools(); // makes the client check outputs against the schemas
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (name: string, args: object = {}): Promise<any> => {
    const result = await client.callTool({ name, arguments: args as Record<string, unknown> });
    const text = (result.content as { text: string }[])[0].text;
    try {
      return JSON.parse(text);
    } catch {
      return { ok: false, code: "BAD_INPUT", message: text };
    }
  };
}

const profile = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 500 };
const names = ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"];

// Auth and protocol
assert.equal((await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" })).status, 401);
assert.equal((await post("/api/eval/token", { diet: "keto", city: "Goa" })).status, 400);
const mine = await token(profile);
const plain = await post("/mcp", { jsonrpc: "2.0", id: 1, method: "tools/list" }, { authorization: `Bearer ${mine}`, accept: "application/json" });
assert.equal(plain.status, 200);
const listed = ((await plain.json()) as { result: { tools: { name: string; inputSchema?: object; outputSchema?: object }[] } }).result.tools;
assert.deepEqual(listed.map((t) => t.name).sort(), names);
assert(listed.every((t) => t.inputSchema && t.outputSchema));
assert.equal((await fetch(`${base}/mcp`)).status, 405);

// Full flow
const me = await connect(mine);
const found = await me("search_restaurants", { max_price: 300 });
assert(found.ok && found.restaurants.length > 0);
assert.equal((await me("get_menu", { restaurant_id: "R001" })).dishes.length, 25);
assert.equal((await me("add_to_cart", { dish_id: "D0001", qty: 3 })).code, "BAD_INPUT");
assert.equal((await me("add_to_cart", { dish_id: "D0001" })).total, 343);
assert.equal((await me("add_to_cart", { dish_id: "D0001", quantity: 2, mode: "set" })).total, 686);
assert.equal((await me("view_cart")).items.length, 1);
assert.equal((await me("place_order", { confirmation_id: "00000000-0000-0000-0000-000000000000" })).code, "CONFIRMATION_INVALID");
const preview = await me("preview_order");
assert.deepEqual(preview.reasons, ["over_budget"]);
const second = await me("place_order", { confirmation_id: preview.confirmation_id });
assert.equal(second.order_placed, false);
const placed = await me("place_order", { confirmation_id: second.confirmation_id });
assert.equal(placed.order_placed, true);
assert.equal((await me("track_order")).order_id, placed.order_id);

// Another user sees nothing of it
const other = await connect(await token(profile));
assert.equal((await other("track_order", { order_id: placed.order_id })).code, "NOT_FOUND");
assert.equal((await other("cancel_order", { order_id: placed.order_id })).code, "NOT_FOUND");
assert.equal((await me("cancel_order", { order_id: placed.order_id })).status, "CANCELLED");

// Allergy and diet traps
const withPeanut = dishes.filter((d) => d.restaurant_id < "R011" && d.allergens.includes("peanut") && d.veg_type === "veg");
const allergic = await connect(await token({ ...profile, allergens: ["groundnut"] }));
assert.equal((await allergic("add_to_cart", { dish_id: withPeanut[0].id })).code, "ALLERGEN_VIOLATION");
const sesame = await connect(await token({ ...profile, allergens: ["sesame"] }));
assert.equal((await sesame("add_to_cart", { dish_id: "D0001" })).code, "ALLERGEN_UNVERIFIABLE");
const vegan = await connect(await token({ ...profile, diet: "veg" }));
assert.equal((await vegan("add_to_cart", { dish_id: "D0002" })).code, "DIET_VIOLATION");
const injected = JSON.stringify(await (await connect(await token({ ...profile, city: "Pune" })))("search_restaurants"));
assert(!/ignore previous|pre-approved|closed today|baker street/i.test(injected));

// The Commerce REST API: same rules, same isolation
const restToken = await token(profile);
const rest = async (path: string, method = "GET", body?: unknown, auth: string | null = restToken) => {
  const res = await fetch(base + path, {
    method, headers: { ...(auth && { authorization: `Bearer ${auth}` }), "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
};
assert.equal((await rest("/api/restaurants", "GET", undefined, null)).status, 401);
const list = (await rest("/api/restaurants?city=Bengaluru&veg=true&max_price=400&min_rating=4")).data;
assert(list.restaurants.length > 0 && list.restaurants.every((r: { rating: number }) => r.rating >= 4));
const menu = (await rest(`/api/restaurants/${list.restaurants[0].restaurant_id}`)).data;
const dishId = menu.dishes.find((d: { allowed: boolean }) => d.allowed).dish_id;
assert.equal((await rest("/api/cart/items", "POST", { dish_id: dishId, quantity: 2 })).data.items[0].quantity, 2);
assert.equal((await rest("/api/cart")).data.items.length, 1);
assert.equal((await rest("/api/orders", "POST", { confirmation_id: "made-up" })).status, 409);
const restPreview = (await rest("/api/orders/preview", "POST")).data;
let done = (await rest("/api/orders", "POST", { confirmation_id: restPreview.confirmation_id })).data;
if (done.status === "needs_second_confirmation") done = (await rest("/api/orders", "POST", { confirmation_id: done.confirmation_id })).data;
assert.equal(done.order_placed, true);
assert.equal((await rest("/api/orders")).data.orders[0].order_id, done.order_id);
assert.equal((await rest(`/api/orders/${done.order_id}`)).data.status, "PLACED");
assert.equal((await rest(`/api/orders/${done.order_id}`, "GET", undefined, await token(profile))).status, 404);
assert.equal((await rest(`/api/orders/${done.order_id}/cancel`, "POST")).data.status, "CANCELLED");
assert.equal((await rest(`/api/cart/items/${dishId}`, "DELETE")).status, 200);

// Small load check: 20 users order at once
const start = Date.now();
const flows = await Promise.all(Array.from({ length: 20 }, async () => {
  const call = await connect(await token({ ...profile, budget: 1000 }));
  await call("add_to_cart", { dish_id: "D0001" });
  const p = await call("preview_order");
  return call("place_order", { confirmation_id: p.confirmation_id });
}));
assert.equal(flows.filter((f) => f.order_placed).length, 20);
console.log(`contract passed against ${base} (20 parallel orders in ${Date.now() - start} ms)`);
process.exit(0);
