import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import { beforeAll, expect, test } from "vitest";
import rawDishes from "../data/dishes.json";
import type { Db } from "../db/index";
import * as schema from "../db/schema";
import { seed } from "../db/seed-data";
import { createUser } from "../lib/auth";
import { CITIES } from "../lib/commerce/geo";
import { addToGroup, createGroup, placeGroup, previewGroup, removeFromGroup, viewGroup } from "../lib/commerce/group";
import { placeOrder, previewOrder, trackOrder } from "../lib/commerce/orders";

let db: Db;
beforeAll(async () => {
  const local = drizzle(new PGlite(), { schema });
  await migrate(local, { migrationsFolder: "db/migrations" });
  db = local;
  await seed(db);
}, 60_000);

const menu = rawDishes.filter((d) => d.restaurant_id === "R001");
const plain = menu.find((d) => !d.allergens.length && d.veg_type === "veg")!;
const nutty = menu.find((d) => d.allergens.includes("peanut"))!;

async function host(budget: number | null = 5000) {
  const [lat, lng] = CITIES.Bengaluru;
  const user = await createUser(db, { address: "Home 1", city: "Bengaluru", lat, lng, diet: "nonveg", budget });
  const group = await createGroup(db, user.id, "R001");
  if (!group.ok) throw new Error(group.code);
  return { id: user.id, code: group.code };
}
const friend = (code: string, member: string, dishId: string, extra: Partial<Parameters<typeof addToGroup>[2]> = {}) =>
  addToGroup(db, code, { member, diet: "nonveg", allergens: [], dishId, quantity: 1, ...extra });

test("each friend's own allergies and diet are enforced", async () => {
  const { code } = await host();
  expect(await friend(code, "Ravi", nutty.id, { allergens: ["peanut"] })).toMatchObject({ ok: false, code: "ALLERGEN_VIOLATION" });
  expect(await friend(code, "Meena", nutty.id)).toMatchObject({ ok: true });
  const meat = rawDishes.find((d) => d.restaurant_id === "R001" && d.veg_type === "nonveg");
  if (meat) expect(await friend(code, "Sita", meat.id, { diet: "veg" })).toMatchObject({ ok: false, code: "DIET_VIOLATION" });
  expect(await friend(code, "Ravi", "D3000")).toMatchObject({ ok: false, code: "NOT_FOUND" });
});

test("only the host orders, and the same dish from two friends is one line", async () => {
  const { id, code } = await host();
  const stranger = (await host()).id;
  await friend(code, "Ravi", plain.id);
  await friend(code, "Meena", plain.id, { quantity: 2 });
  expect(await previewGroup(db, code, stranger)).toMatchObject({ ok: false, code: "NOT_FOUND" });
  const preview = await previewGroup(db, code, id) as { confirmation_id: string };
  const placed = await placeGroup(db, code, id, preview.confirmation_id) as { order_id: string };
  expect(await trackOrder(db, id, placed.order_id)).toMatchObject({ total: plain.price * 3, items: [{ quantity: 3 }] });
  expect(await placeGroup(db, code, id, preview.confirmation_id)).toMatchObject({ ok: false, code: "GROUP_ORDERED" });
  expect(await friend(code, "Late", plain.id)).toMatchObject({ ok: false });
});

test("a change after the preview needs a new one, and over budget needs a second yes", async () => {
  const { id, code } = await host(100);
  await friend(code, "Ravi", plain.id);
  const first = await previewGroup(db, code, id) as { confirmation_id: string };
  await friend(code, "Meena", plain.id);
  expect(await placeGroup(db, code, id, first.confirmation_id)).toMatchObject({ code: "CART_CHANGED" });
  const second = await previewGroup(db, code, id) as { confirmation_id: string };
  const ask = await placeGroup(db, code, id, second.confirmation_id) as { order_placed: boolean; confirmation_id: string };
  expect(ask.order_placed).toBe(false);
  expect(await placeGroup(db, code, id, ask.confirmation_id)).toMatchObject({ order_placed: true });
});

test("a group confirmation cannot place the cart, nor a cart confirmation the group", async () => {
  const { id, code } = await host();
  await friend(code, "Ravi", plain.id);
  const groupId = (await previewGroup(db, code, id) as { confirmation_id: string }).confirmation_id;
  expect(await placeOrder(db, id, groupId)).toMatchObject({ ok: false });
  expect(await previewOrder(db, id)).toMatchObject({ ok: false, code: "CART_EMPTY" });
});

test("the shared view has no host details, and only the host removes a line", async () => {
  const { id, code } = await host();
  await friend(code, "Ravi", plain.id);
  const seen = await viewGroup(db, code) as { is_host: boolean; items: { id: string }[] };
  expect(seen.is_host).toBe(false);
  expect(JSON.stringify(seen)).not.toContain("Home 1");
  expect(await removeFromGroup(db, code, (await host()).id, seen.items[0].id)).toMatchObject({ ok: false });
  expect(await removeFromGroup(db, code, id, seen.items[0].id)).toMatchObject({ ok: true });
  expect(await viewGroup(db, "nonsense")).toMatchObject({ ok: false });
});
