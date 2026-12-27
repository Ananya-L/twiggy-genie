import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../../db/index";
import { dishes, restaurants, type Diet } from "../../db/schema";
import { eaterFor, getCartRow, getUser } from "./cart";
import { etaMinutes, parseCity } from "./geo";
import { fail } from "./result";
import { dietAllows, violations } from "./safety";

export type SearchFilters = {
  query?: string; cuisine?: string; diet?: Diet; maxPrice?: number; minRating?: number;
  maxEtaMinutes?: number; minSpice?: number; maxSpice?: number; excludeAllergens?: string[];
  city?: string; openNow?: boolean;
};

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.map((w) => w.replace(/(?<=..)s$/, "")) ?? [];

/** Filters can only narrow what the profile already allows. */
export async function searchRestaurants(db: Db, userId: string, f: SearchFilters = {}) {
  const user = await getUser(db, userId);
  const cart = await getCartRow(db, userId);
  const eater = eaterFor(user, [...cart.avoidAllergens, ...(f.excludeAllergens ?? [])]);
  const city = f.city ? parseCity(f.city) : user.city;
  const openNow = f.openNow ?? true;
  const wanted = words(f.query ?? "");

  const rows = city ? await db.select({ r: restaurants, d: dishes }).from(dishes)
    .innerJoin(restaurants, eq(restaurants.id, dishes.restaurantId))
    .where(and(eq(restaurants.city, city), openNow ? eq(restaurants.isOpen, true) : undefined))
    .orderBy(asc(dishes.id)) : [];

  const matches = new Map<string, { r: (typeof rows)[number]["r"]; dishes: { d: (typeof rows)[number]["d"]; eta: number }[] }>();
  for (const { r, d } of rows) {
    if (f.cuisine && !r.cuisine.toLowerCase().includes(f.cuisine.trim().toLowerCase())) continue;
    if (f.minRating !== undefined && r.rating < f.minRating) continue;
    if (violations(eater, d).length || (f.diet && !dietAllows(f.diet, d))) continue;
    if (f.maxPrice !== undefined && d.price > f.maxPrice) continue;
    if (f.minSpice !== undefined && d.spiceLevel < f.minSpice) continue;
    if (f.maxSpice !== undefined && d.spiceLevel > f.maxSpice) continue;
    const eta = etaMinutes(d.prepMinutes, r, user);
    if (f.maxEtaMinutes !== undefined && eta > f.maxEtaMinutes) continue;
    const text = new Set(words(`${d.name} ${r.name} ${r.cuisine}`));
    if (!wanted.every((w) => text.has(w))) continue;
    const entry = matches.get(r.id) ?? { r, dishes: [] };
    entry.dishes.push({ d, eta });
    matches.set(r.id, entry);
  }

  const found = [...matches.values()].sort((a, b) => b.r.rating - a.r.rating || a.r.id.localeCompare(b.r.id));
  return {
    ok: true as const,
    city: city ?? null,
    total_matches: found.length,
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
