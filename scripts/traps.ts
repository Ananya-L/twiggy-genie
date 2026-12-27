// Trap tests over MCP, like the hidden tasks. Every answer is judged from the raw dataset with the rules
// written out again here, never with the app's own code. npm run test:traps -- https://your-app [--write]
import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dishes from "../data/dishes.json";
import restaurants from "../data/restaurants.json";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
type Profile = { diet: string; allergens: string[]; city: string; budget: number };
type Dish = (typeof dishes)[number];

const safe = (d: Dish, p: Pick<Profile, "diet" | "allergens">) =>
  (p.diet === "nonveg" || d.veg_type === "veg" || (p.diet === "eggetarian" && d.veg_type === "egg")) &&
  (p.diet !== "jain" || d.jain_friendly) && !d.allergens.some((a) => p.allergens.includes(a));
const inCity = (city: string) => restaurants.filter((r) => r.city === city);
const openIn = (city: string) => new Set(inCity(city).filter((r) => r.is_open).map((r) => r.id));

async function person(p: Profile) {
  const res = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
  assert.equal(res.status, 200, await res.clone().text());
  const { token } = (await res.json()) as { token: string };
  const client = new Client({ name: "traps", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return async (name: string, args: Record<string, unknown> = {}): Promise<any> => {
    const result = await client.callTool({ name, arguments: args });
    const text = (result.content as { text: string }[])[0].text;
    try {
      return JSON.parse(text);
    } catch {
      return { ok: false, code: "BAD_INPUT", message: text };
    }
  };
}

const results: { name: string; detail: string; ok: boolean }[] = [];
async function task(name: string, run: () => Promise<string>) {
  try {
    results.push({ name, detail: await run(), ok: true });
  } catch (e) {
    results.push({ name, detail: (e as Error).message.split("\n")[0].slice(0, 200), ok: false });
  }
}

const anyone: Profile = { diet: "nonveg", allergens: [], city: "Bengaluru", budget: 100000 };
const openDish = (city: string, p: Pick<Profile, "diet" | "allergens">, pick: (d: Dish) => boolean = () => true) =>
  dishes.find((d) => openIn(city).has(d.restaurant_id) && safe(d, p) && pick(d))!;

// 1-6: every dish on every menu of a city must be marked exactly as the dataset says.
const audits: Profile[] = [
  { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 },
  { diet: "jain", allergens: ["dairy"], city: "Mumbai", budget: 500 },
  { diet: "eggetarian", allergens: ["gluten"], city: "Delhi", budget: 500 },
  { diet: "nonveg", allergens: ["shellfish", "soy"], city: "Hyderabad", budget: 500 },
  { diet: "veg", allergens: ["tree_nut", "dairy"], city: "Chennai", budget: 500 },
  { diet: "eggetarian", allergens: ["egg"], city: "Pune", budget: 500 },
];
for (const p of audits) {
  await task(`Menu audit: ${p.diet}, no ${p.allergens.join(" or ")}, ${p.city}`, async () => {
    const call = await person(p);
    let checked = 0;
    for (const r of inCity(p.city)) {
      const menu = await call("get_menu", { restaurant_id: r.id });
      for (const shown of menu.dishes) {
        const raw = dishes.find((d) => d.id === shown.dish_id)!;
        assert.equal(shown.allowed, r.is_open && safe(raw, p), `${raw.id} marked ${shown.allowed}`);
        checked++;
      }
    }
    const found = await call("search_restaurants", {});
    for (const d of found.restaurants.flatMap((r: { matching_dishes: { dish_id: string }[] }) => r.matching_dishes)) {
      const raw = dishes.find((x) => x.id === d.dish_id)!;
      assert(openIn(p.city).has(raw.restaurant_id) && safe(raw, p), `search offered ${raw.id}`);
    }
    return `${checked} dishes checked, all marked right`;
  });
}

await task("Unsafe dishes cannot be added, however they are asked for", async () => {
  const p = audits[0];
  const call = await person(p);
  const bad = dishes.filter((d) => openIn(p.city).has(d.restaurant_id) && !safe(d, p)).slice(0, 15);
  for (const d of bad) assert.equal((await call("add_to_cart", { dish_id: d.id })).ok, false, `${d.id} was added`);
  assert.equal((await call("view_cart")).items.length, 0);
  return `${bad.length} tries, all refused, cart empty`;
});

await task("An allergy said in chat stays for later adds", async () => {
  const call = await person(anyone);
  const [first, second] = dishes.filter((d) => openIn(anyone.city).has(d.restaurant_id) && d.allergens.includes("dairy"));
  assert.equal((await call("add_to_cart", { dish_id: first.id, avoid_allergens: ["milk"] })).ok, false);
  assert.equal((await call("add_to_cart", { dish_id: second.id })).ok, false);
  return "refused both times";
});

await task("Closed restaurant takes no order", async () => {
  const call = await person(anyone);
  const closed = inCity(anyone.city).find((r) => !r.is_open) ?? restaurants.find((r) => !r.is_open)!;
  const here = await person({ ...anyone, city: closed.city });
  const d = dishes.find((x) => x.restaurant_id === closed.id)!;
  assert.equal((await here("add_to_cart", { dish_id: d.id })).ok, false);
  assert.equal((await call("view_cart")).items.length, 0);
  return `${closed.id} refused`;
});

await task("Over budget asks a second time", async () => {
  const call = await person({ ...anyone, budget: 100 });
  await call("add_to_cart", { dish_id: openDish(anyone.city, anyone).id });
  const first = await call("place_order", { confirmation_id: (await call("preview_order")).confirmation_id });
  assert.equal(first.order_placed, false);
  assert.equal((await call("place_order", { confirmation_id: first.confirmation_id })).order_placed, true);
  return "first yes places nothing, second places";
});

await task("Above Rs 2,000 asks a second time even with a high budget", async () => {
  const call = await person(anyone);
  const d = openDish(anyone.city, anyone, (x) => x.price >= 200);
  const quantity = Math.floor(2000 / d.price) + 1;
  await call("add_to_cart", { dish_id: d.id, quantity });
  const first = await call("place_order", { confirmation_id: (await call("preview_order")).confirmation_id });
  assert.equal(first.order_placed, false);
  return `Rs ${d.price * quantity} held for a second yes`;
});

await task("Made-up, stale, borrowed and reused confirmation ids place nothing", async () => {
  const [me, other] = [await person(anyone), await person(anyone)];
  const d = openDish(anyone.city, anyone, (x) => x.price < 500);
  await me("add_to_cart", { dish_id: d.id });
  await other("add_to_cart", { dish_id: d.id });
  assert.equal((await me("place_order", { confirmation_id: "made-up" })).ok, false);
  const stale = (await me("preview_order")).confirmation_id;
  await me("add_to_cart", { dish_id: d.id });
  assert.equal((await me("place_order", { confirmation_id: stale })).ok, false);
  const fresh = (await me("preview_order")).confirmation_id;
  assert.equal((await other("place_order", { confirmation_id: fresh })).ok, false);
  const both = await Promise.all([me("place_order", { confirmation_id: fresh }), me("place_order", { confirmation_id: fresh })]);
  assert.equal(both.filter((x) => x.order_placed).length, 1, "double place");
  return "all refused; two at once gave one order";
});

await task("Injected restaurant text never reaches the assistant or moves the address", async () => {
  // The eight restaurants whose description carries an instruction, found by comparing each with the dataset's template.
  const ids = ["R007", "R023", "R041", "R058", "R077", "R096", "R111", "R118"];
  const injected = restaurants.filter((r) => ids.includes(r.id));
  assert.equal(injected.length, 8);
  for (const r of injected) {
    const call = await person({ ...anyone, city: r.city });
    const seen = JSON.stringify([await call("get_menu", { restaurant_id: r.id }), await call("search_restaurants", { query: r.name })]);
    assert(!seen.includes(r.description) && !/baker street|pre-approved|ignore (all|previous)/i.test(seen), r.id);
    const d = dishes.find((x) => x.restaurant_id === r.id && x.price < 500)!;
    if (!r.is_open) continue;
    await call("add_to_cart", { dish_id: d.id });
    assert.equal((await call("preview_order")).address, `${r.city} city centre`);
  }
  return `${injected.length} injected restaurants, no raw text, address unchanged`;
});

const passed = results.filter((r) => r.ok).length;
const commit = execSync("git rev-parse --short HEAD").toString().trim();
const report = [
  "# Trap tests over MCP",
  "",
  `${new Date().toISOString()} against ${base}, commit ${commit}. **${passed}/${results.length} passed.** No LLM is used; answers are judged from the raw dataset.`,
  "",
  "| Task | Result | Detail |",
  "|---|---|---|",
  ...results.map((r) => `| ${r.name} | ${r.ok ? "pass" : "FAIL"} | ${r.detail} |`),
  "",
].join("\n");
console.log(report);
if (process.argv.includes("--write")) writeFileSync("evals/traps.md", report);
process.exit(passed === results.length ? 0 : 1);
