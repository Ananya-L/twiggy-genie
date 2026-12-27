import { createHash } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/index";
import { cartItems, carts, dishes, restaurants, users, type Allergen } from "../../db/schema";
import { etaMinutes } from "./geo";
import { fail } from "./result";
import { normalizeAllergens, violationCode, violations, type Eater } from "./safety";

export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export const SECOND_CONFIRMATION_ABOVE = 2000;
export const MAX_QUANTITY = 50;

/** Profile rules plus allergies stated in chat and saved on the cart. */
export function eaterFor(
  user: { diet: Eater["diet"]; allergens: Allergen[]; unverifiedAllergens: string[] },
  avoid: string[],
): Eater {
  const extra = normalizeAllergens(avoid);
  return {
    diet: user.diet,
    allergens: [...new Set([...user.allergens, ...extra.known])].sort(),
    unverified: [...new Set([...user.unverifiedAllergens, ...extra.unknown])].sort(),
  };
}

export async function getUser(db: Db | Tx, userId: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  if (!user) throw new Error("user missing");
  return user;
}

export async function getCartRow(db: Db | Tx, userId: string) {
  const [cart] = await db.select().from(carts).where(eq(carts.userId, userId));
  if (!cart) throw new Error("cart missing");
  return cart;
}

/** The per-user lock. Every cart write, preview and place takes it before reading the cart. */
export async function lockCart(tx: Tx, userId: string) {
  const [cart] = await tx.select().from(carts).where(eq(carts.userId, userId)).for("update");
  if (!cart) throw new Error("cart missing");
  return cart;
}

/** Everything view, preview and place need, computed one way only. */
export async function readCart(db: Db | Tx, userId: string) {
  const user = await getUser(db, userId);
  const cart = await getCartRow(db, userId);
  const rows = await db.select({ dish: dishes, quantity: cartItems.quantity }).from(cartItems)
    .innerJoin(dishes, eq(dishes.id, cartItems.dishId))
    .where(eq(cartItems.userId, userId)).orderBy(asc(dishes.id));
  const [restaurant] = cart.restaurantId
    ? await db.select().from(restaurants).where(eq(restaurants.id, cart.restaurantId))
    : [];

  const eater = eaterFor(user, cart.avoidAllergens);
  const items = rows.map(({ dish, quantity }) => ({
    dish_id: dish.id, name: dish.name, quantity, unit_price: dish.price,
    line_total: dish.price * quantity, problems: violations(eater, dish),
  }));
  const total = items.reduce((sum, i) => sum + i.line_total, 0);

  const problems: { code: ReturnType<typeof violationCode> | "RESTAURANT_CLOSED" | "OUT_OF_CITY"; reasons: string[] }[] = [];
  if (restaurant && !restaurant.isOpen) problems.push({ code: "RESTAURANT_CLOSED", reasons: [restaurant.id] });
  if (restaurant && restaurant.city !== user.city) problems.push({ code: "OUT_OF_CITY", reasons: [restaurant.city] });
  for (const i of items) if (i.problems.length) problems.push({ code: violationCode(i.problems), reasons: [i.dish_id, ...i.problems] });

  const secondReasons: ("over_2000" | "over_budget")[] = [];
  if (total > SECOND_CONFIRMATION_ABOVE) secondReasons.push("over_2000");
  const limit = Math.min(user.budget ?? Infinity, cart.maxTotal ?? Infinity);
  if (total > limit) secondReasons.push("over_budget");

  const eta = restaurant && rows.length
    ? etaMinutes(Math.max(...rows.map((r) => r.dish.prepMinutes)), restaurant, user)
    : null;

  // Anything that affects safety, price or destination belongs here.
  const fingerprint = createHash("sha256").update(JSON.stringify({
    items: items.map((i) => [i.dish_id, i.quantity, i.unit_price]),
    address: [user.address, user.city, user.lat, user.lng],
    eater, budget: user.budget, maxTotal: cart.maxTotal,
  })).digest("hex");

  return { user, cart, restaurant: restaurant ?? null, items, total, eta, problems, secondReasons, fingerprint };
}

export async function viewCart(db: Db | Tx, userId: string) {
  const c = await readCart(db, userId);
  return {
    ok: true as const,
    restaurant_id: c.restaurant?.id ?? null,
    restaurant_name: c.restaurant?.name ?? null,
    items: c.items,
    total: c.total,
    eta_minutes: c.eta,
    budget: c.user.budget,
    max_total: c.cart.maxTotal,
    avoid_allergens: c.cart.avoidAllergens,
    requires_second_confirmation: c.secondReasons.length > 0,
    reasons: c.secondReasons,
  };
}

export type AddInput = {
  dishId: string; quantity?: number; mode?: "add" | "set"; replaceCart?: boolean; avoidAllergens?: string[];
  maxTotal?: number;
};

/** Adds to the allergies picked up in chat. Call inside a transaction that holds the cart lock. */
async function saveAvoid(tx: Tx, userId: string, have: string[], more: string[]) {
  const next = normalizeAllergens([...have, ...more]);
  const avoid = [...next.known, ...next.unknown];
  await tx.update(carts).set({ avoidAllergens: avoid }).where(eq(carts.userId, userId));
  return avoid;
}

/** A client's argument can only lower the limit. What the person typed themselves (replace) may raise it. */
export const saveLimit = (tx: Tx, userId: string, maxTotal: number, replace = false) =>
  tx.update(carts).set({ maxTotal: replace ? Math.floor(maxTotal) : sql`least(${carts.maxTotal}, ${Math.floor(maxTotal)}::int)` })
    .where(eq(carts.userId, userId));

/** What code read in a chat message, saved before the model acts on it. */
export function rememberChat(db: Db, userId: string, said: { allergens: string[]; maxTotal?: number }) {
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    if (said.allergens.length) await saveAvoid(tx, userId, cart.avoidAllergens, said.allergens);
    if (said.maxTotal) await saveLimit(tx, userId, said.maxTotal, true);
  });
}

/** Blocks on diet, allergens and closed restaurants. Never on budget. */
export function addToCart(db: Db, userId: string, input: AddInput) {
  const { dishId, quantity = 1, mode = "add", replaceCart = false, avoidAllergens = [] } = input;
  return db.transaction(async (tx) => {
    const cart = await lockCart(tx, userId);
    const user = await getUser(tx, userId);

    // Saved before any check, so a blocked add still remembers the allergy.
    let avoid = cart.avoidAllergens;
    if (avoidAllergens.length) avoid = await saveAvoid(tx, userId, avoid, avoidAllergens);
    if (input.maxTotal) await saveLimit(tx, userId, input.maxTotal);

    const mine = and(eq(cartItems.userId, userId), eq(cartItems.dishId, dishId));
    const [existing] = await tx.select().from(cartItems).where(mine);
    const have = existing?.quantity ?? 0;
    // "quantity 0" means remove, whatever the mode says.
    const want = mode === "set" || quantity === 0 ? quantity : have + quantity;
    if (want > MAX_QUANTITY) return fail("QUANTITY_LIMIT");

    // Lowering or removing is always allowed.
    if (want <= have || want === 0) {
      if (want === 0) await tx.delete(cartItems).where(mine);
      else await tx.update(cartItems).set({ quantity: want }).where(mine);
      const left = await tx.select().from(cartItems).where(eq(cartItems.userId, userId));
      if (!left.length) await tx.update(carts).set({ restaurantId: null }).where(eq(carts.userId, userId));
      return { ...(await viewCart(tx, userId)), warnings: [] as string[] };
    }

    const [found] = await tx.select({ dish: dishes, restaurant: restaurants }).from(dishes)
      .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId)).where(eq(dishes.id, dishId));
    if (!found) return fail("NOT_FOUND");
    const { dish, restaurant } = found;
    if (!restaurant.isOpen) return fail("RESTAURANT_CLOSED");
    const reasons = violations(eaterFor(user, avoid), dish);
    if (reasons.length) return fail(violationCode(reasons), { reasons });

    if (cart.restaurantId !== restaurant.id) {
      const held = await tx.select().from(cartItems).where(eq(cartItems.userId, userId));
      if (held.length && !replaceCart) return fail("CART_HAS_OTHER_RESTAURANT");
      await tx.delete(cartItems).where(eq(cartItems.userId, userId));
      await tx.update(carts).set({ restaurantId: restaurant.id }).where(eq(carts.userId, userId));
    }
    await tx.insert(cartItems).values({ userId, dishId, restaurantId: restaurant.id, quantity: want })
      .onConflictDoUpdate({ target: [cartItems.userId, cartItems.dishId], set: { quantity: want } });

    const warnings = restaurant.city === user.city ? [] : [`This restaurant is in ${restaurant.city}; you cannot order it to ${user.city}.`];
    return { ...(await viewCart(tx, userId)), warnings };
  });
}
