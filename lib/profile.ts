import { z } from "zod";
import { CITIES, parseCity, type City } from "./commerce/geo";
import { normalizeAllergens } from "./commerce/safety";
import { DIETS } from "../db/schema";

export const DIET_SPELLINGS: Record<string, (typeof DIETS)[number]> = {
  veg: "veg", vegetarian: "veg", jain: "jain", eggetarian: "eggetarian", nonveg: "nonveg", "non-veg": "nonveg", non_veg: "nonveg",
  "non veg": "nonveg", "non-vegetarian": "nonveg", "non vegetarian": "nonveg",
};

export const profileSchema = z.object({
  diet: z.string().max(20).transform((v, ctx) => {
    const diet = DIET_SPELLINGS[v.trim().toLowerCase()];
    if (!diet) ctx.addIssue({ code: "custom", message: `diet must be one of ${DIETS.join(", ")}` });
    return diet;
  }),
  // One word or null are accepted as well as a list.
  allergens: z.preprocess((v) => (v == null ? [] : typeof v === "string" ? [v] : v), z.array(z.string().max(40)).max(20)),
  city: z.string().max(40).transform((v, ctx) => {
    const city = parseCity(v);
    if (!city) ctx.addIssue({ code: "custom", message: `city must be one of ${Object.keys(CITIES).join(", ")}` });
    return city as City;
  }),
  budget: z.preprocess((v) => (typeof v === "string" ? (v.trim() ? Number(v) : null) : v),
    z.number().min(1).max(1_000_000).transform(Math.floor).nullish()),
  address: z.string().trim().min(3).max(200).regex(/^[^\p{Cc}]+$/u).optional(),
});

/** Turns a checked profile into the columns of the users table. */
export function profileColumns(p: z.output<typeof profileSchema>) {
  const { known, unknown } = normalizeAllergens(p.allergens);
  const [lat, lng] = CITIES[p.city];
  return {
    diet: p.diet, city: p.city, lat, lng, address: p.address ?? `${p.city} city centre`,
    allergens: known, unverifiedAllergens: unknown, budget: p.budget ?? null,
  };
}
