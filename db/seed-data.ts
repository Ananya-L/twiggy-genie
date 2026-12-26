import dishRows from "../data/dishes.json";
import restaurantRows from "../data/restaurants.json";
import type { Db } from "./index";
import { dishes, restaurants, type Allergen, type VegType } from "./schema";

const SAFE_NAME = /^[A-Za-z0-9 ()]{3,50}$/;

function checkName(row: { id: string; name: string }) {
  if (!SAFE_NAME.test(row.name)) throw new Error(`Unsafe name in dataset row ${row.id}`);
}

// Idempotent: a second run changes nothing.
export async function seed(db: Db) {
  [...restaurantRows, ...dishRows].forEach(checkName);
  await db.insert(restaurants).values(restaurantRows.map((r) => ({
    id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, lat: r.lat, lng: r.lng,
    rating: r.rating, openHours: r.open_hours, isOpen: r.is_open, priceBand: r.price_band,
  }))).onConflictDoNothing();
  const rows = dishRows.map((d) => ({
    id: d.id, restaurantId: d.restaurant_id, name: d.name, vegType: d.veg_type as VegType,
    jainFriendly: d.jain_friendly, spiceLevel: d.spice_level, allergens: d.allergens as Allergen[],
    price: d.price, prepMinutes: d.prep_minutes, rating: d.rating,
  }));
  for (let i = 0; i < rows.length; i += 500) {
    await db.insert(dishes).values(rows.slice(i, i + 500)).onConflictDoNothing();
  }
}
