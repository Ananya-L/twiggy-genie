// Live check of a group order: a signed-in host, a friend with no account, then preview and place.
// Run: npm run test:group -- https://your-app
import assert from "node:assert/strict";

const base = (process.argv[2] ?? "http://localhost:3000").replace(/\/$/, "");
let cookie = "";
async function call(path: string, body?: unknown, signedIn = true) {
  const res = await fetch(base + path, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", origin: base, ...(signedIn ? { cookie } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  cookie ||= res.headers.get("set-cookie")?.split(";")[0] ?? "";
  return { status: res.status, data: await res.json() };
}

await call("/api/auth/demo", {});
const place = (await call("/api/restaurants")).data.restaurants[0];
const { code } = (await call("/api/group", { restaurant_id: place.restaurant_id })).data;
const { menu } = (await call(`/api/group/${code}`, undefined, false)).data;
const nutty = menu.find((d: { allergens: string[] }) => d.allergens.includes("peanut"));
const safe = menu.filter((d: { allergens: string[]; veg_type: string }) => d.veg_type === "veg" && !d.allergens.includes("peanut"))
  .sort((a: { price: number }, b: { price: number }) => a.price - b.price)[0];
const line = (dish_id: string) => ({ member: "Friend", diet: "veg", allergens: ["peanut"], dish_id, quantity: 1 });

if (nutty) assert.equal((await call(`/api/group/${code}`, line(nutty.dish_id), false)).status, 409, "friend's allergy");
assert.equal((await call(`/api/group/${code}`, line(safe.dish_id), false)).status, 200, "friend adds");
assert.equal((await call(`/api/group/${code}/order`, {}, false)).status, 401, "a guest cannot order");
const bill = (await call(`/api/group/${code}/order`, {})).data;
let done = (await call(`/api/group/${code}/order`, { confirmation_id: bill.confirmation_id })).data;
if (!done.order_placed) done = (await call(`/api/group/${code}/order`, { confirmation_id: done.confirmation_id })).data;
assert.equal(done.order_placed, true, "host places");
console.log(`group order passed against ${base} (total ₹${done.total})`);
