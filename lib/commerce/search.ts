import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../../db/index";
import { dishes, restaurants, type Diet } from "../../db/schema";
import { eaterFor, getCartRow, getUser } from "./cart";
import { etaMinutes, parseCity } from "./geo";
import { statedLimit } from "../genie/limit";
import { fail } from "./result";
import { dietAllows, statedAllergens, violations } from "./safety";

export type SearchFilters = {
  query?: string; cuisine?: string; diet?: Diet; maxPrice?: number; minRating?: number;
  maxEtaMinutes?: number; minSpice?: number; maxSpice?: number; excludeAllergens?: string[];
  city?: string; openNow?: boolean;
};

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.map((w) => w.replace(/(?<=..)s$/, "")) ?? [];

// Words people add that name no dish: "veg lunch", "South Indian food", "something healthy".
const FILLER = new Set(["a", "an", "the", "some", "something", "any", "food", "dish", "dishe", "item", "meal", "lunch", "dinner", "breakfast", "order", "me", "for"]);

// "without peanuts" and "nut free" say what to leave out, not what a dish is called.
const LEAVE_OUT = /\b(without|no|bina) (any )?(peanuts?|tree ?nuts?|nuts?|dairy|milk|gluten|soya?|eggs?|shellfish|seafood)\b|\b(peanut|nut|dairy|milk|gluten|soy|egg)[ -]free\b/g;

// "in 30 minutes" and "under Rs 300" are limits, not words in a dish name.
const WITHIN = /\b(?:in|within|under|less than)\s*(\d{1,3})\s*min(?:ute)?s?\b/;
const PRICE = /\b(?:under|below|less than|within|up ?to|max)\s*(?:\u20b9|rs\.?|inr)?\s*[\d,]+(?:\s*(?:rupees|rs\b))?|\b[\d,]+\s*(?:rs\.?|rupaye|rupees)?\s*ke andar\b/;

/** Splits a free-text query into words to match and the filters hidden in it. */
function readQuery(query: string) {
  const nonVeg = /\bnon[ -]?veg(etarian)?\b/g;
  const notSpicy = /\b(less|not|no|non)[ -]?spicy\b/g;
  const lower = query.toLowerCase();
  const all = words(lower.replace(LEAVE_OUT, " ").replace(WITHIN, " ").replace(PRICE, " ").replace(nonVeg, " ").replace(notSpicy, " "));
  const has = (w: string) => all.includes(w);
  const mild = lower.search(notSpicy) >= 0 || has("mild");
  return {
    wanted: all.filter((w) => !FILLER.has(w) && !["veg", "vegetarian", "jain", "spicy", "mild"].includes(w)),
    nonVegOnly: lower.search(nonVeg) >= 0,
    diet: has("jain") ? ("jain" as const) : has("veg") || has("vegetarian") ? ("veg" as const) : undefined,
    minSpice: has("spicy") && !mild ? 3 : undefined,
    maxSpice: mild ? 2 : undefined,
    maxEta: Number(WITHIN.exec(lower)?.[1]) || undefined,
    maxPrice: statedLimit(lower.replace(WITHIN, " ")) || undefined,
  };
}

/** Filters can only narrow what the profile already allows. */
export async function searchRestaurants(db: Db, userId: string, f: SearchFilters = {}) {
  const user = await getUser(db, userId);
  const cart = await getCartRow(db, userId);
  const eater = eaterFor(user, [...cart.avoidAllergens, ...(f.excludeAllergens ?? []), ...statedAllergens(f.query ?? "")]);
  const city = f.city ? parseCity(f.city) : user.city;
  const openNow = f.openNow ?? true;
  const asked = readQuery(f.query ?? "");
  const wanted = asked.wanted;
  const minSpice = f.minSpice ?? asked.minSpice;
  const maxSpice = f.maxSpice ?? asked.maxSpice;
  const maxPrice = Math.min(f.maxPrice ?? Infinity, asked.maxPrice ?? Infinity);
  const maxEta = Math.min(f.maxEtaMinutes ?? Infinity, asked.maxEta ?? Infinity);
  const named = new Set<string>(); // dish ids whose own name matches the query

  const rows = city ? await db.select({ r: restaurants, d: dishes }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(restaurants.city, city), openNow ? eq(restaurants.isOpen, true) : undefined))
    .orderBy(asc(dishes.id)) : [];

  const matches = new Map<string, { r: (typeof rows)[number]["r"]; dishes: { d: (typeof rows)[number]["d"]; eta: number }[] }>();
  for (const { r, d } of rows) {
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.trim().toLowerCase())) continue;
    if (f.minRating !== undefined && r.rating < f.minRating) continue;
    if (violations(eater, d).length || (f.diet && !dietAllows(f.diet, d))) continue;
    if (asked.diet && !dietAllows(asked.diet, d)) continue;
    if (asked.nonVegOnly && d.vegType !== "nonveg") continue;
    if (d.price > maxPrice) continue;
    if (minSpice !== undefined && d.spiceLevel < minSpice) continue;
    if (maxSpice !== undefined && d.spiceLevel > maxSpice) continue;
    const eta = etaMinutes(d.prepMinutes, r, user);
    if (eta > maxEta) continue;
    const text = new Set(words(`${d.name} ${r.name} ${r.cuisine}`));
    if (!wanted.every((w) => text.has(w))) continue;
    const name = new Set(words(d.name));
    if (wanted.length && wanted.every((w) => name.has(w))) named.add(d.id);
    const entry = matches.get(r.id) ?? { r, dishes: [] };
    entry.dishes.push({ d, eta });
    matches.set(r.id, entry);
  }

  // When some dish is really called what was asked for, show those and not the rest of the menu.
  if (named.size) {
    for (const [id, entry] of matches) {
      entry.dishes = entry.dishes.filter((x) => named.has(x.d.id));
      if (!entry.dishes.length) matches.delete(id);
    }
  }
  const found = [...matches.values()].sort((a, b) => b.r.rating - a.r.rating || a.r.id.localeCompare(b.r.id));
  const note = !found.length && eater.unverified.some((w) => w !== "fish")
    ? "An allergy on this profile has no tag in the menu data, so no dish can be shown as safe. Tell the user this; do not say there are no restaurants."
    : found.length && wanted.length && !named.size
      ? "No dish is named like the query. These matched the restaurant or cuisine name, so say so before suggesting a dish."
      : undefined;
  return {
    ok: true as const,
    city: city ?? null,
    total_matches: found.length,
    ...(note ? { note } : {}),
    restaurants: found.slice(0, 10).map(({ r, dishes: list }) => {
      // The same name repeats at different prices, so show each name once.
      const best = new Map<string, (typeof list)[number]>();
      for (const item of [...list].sort((a, b) => b.d.rating - a.d.rating || a.d.price - b.d.price)) {
        if (!best.has(item.d.name)) best.set(item.d.name, item);
      }
      return {
        restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
        description: `${r.cuisine} restaurant in ${r.city}.`,
        rating: r.rating, price_band: r.priceBand, is_open: r.isOpen,
        eta_minutes: Math.min(...list.map((x) => x.eta)),
        matching_dishes: [...best.values()].slice(0, 3).map(({ d, eta }) => ({
          dish_id: d.id, name: d.name, price: d.price, spice_level: d.spiceLevel, veg_type: d.vegType,
          allergens: d.allergens, rating: d.rating, eta_minutes: eta,
        })),
      };
    }),
  };
}

export async function getMenu(db: Db, userId: string, restaurantId: string) {
  const user = await getUser(db, userId);
  const cart = await getCartRow(db, userId);
  const eater = eaterFor(user, cart.avoidAllergens);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!r) return fail("NOT_FOUND");
  const list = await db.select().from(dishes).where(eq(dishes.restaurantId, r.id)).orderBy(asc(dishes.id));
  return {
    ok: true as const,
    restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine,
    description: `${r.cuisine} restaurant in ${r.city}.`,
    rating: r.rating, is_open: r.isOpen, open_hours: r.openHours,
    delivers_to_you: r.city === user.city,
    dishes: list.map((d) => {
      const blocked = violations(eater, d);
      if (!r.isOpen) blocked.push("restaurant_closed");
      if (r.city !== user.city) blocked.push("out_of_city");
      return {
        dish_id: d.id, name: d.name, price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly,
        spice_level: d.spiceLevel, allergens: d.allergens, rating: d.rating,
        eta_minutes: etaMinutes(d.prepMinutes, r, user),
        allowed: blocked.length === 0, blocked_reasons: blocked,
      };
    }),
  };
}
