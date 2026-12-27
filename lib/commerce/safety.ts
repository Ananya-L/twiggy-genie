// The single place that decides whether a dish is safe for a person. No database access.
import { ALLERGENS, type Allergen, type Diet, type VegType } from "../../db/schema";

const ALIASES: Record<string, string[]> = {
  wheat: ["gluten"], maida: ["gluten"], atta: ["gluten"], rava: ["gluten"], suji: ["gluten"],
  milk: ["dairy"], lactose: ["dairy"], paneer: ["dairy"], ghee: ["dairy"], butter: ["dairy"],
  cheese: ["dairy"], curd: ["dairy"], cream: ["dairy"],
  groundnut: ["peanut"], moongphali: ["peanut"], nut: ["peanut", "tree_nut"],
  treenut: ["tree_nut"], cashew: ["tree_nut"], kaju: ["tree_nut"], almond: ["tree_nut"],
  badam: ["tree_nut"], pistachio: ["tree_nut"], walnut: ["tree_nut"],
  prawn: ["shellfish"], shrimp: ["shellfish"], crab: ["shellfish"], lobster: ["shellfish"], crustacean: ["shellfish"],
  soya: ["soy"], soybean: ["soy"], tofu: ["soy"], anda: ["egg"],
  seafood: ["shellfish", "fish"], sea_food: ["shellfish", "fish"],
  shell_fish: ["shellfish"], soy_bean: ["soy"], peanut_butter: ["peanut"],
};
const NOTHING = new Set(["", "none", "nil", "no", "na", "nothing", "known", "none_known"]);
const isKnown = (w: string): w is Allergen => (ALLERGENS as readonly string[]).includes(w);

/** Turns free text into known allergens plus words the data has no tag for. */
export function normalizeAllergens(words: string[]) {
  const known = new Set<Allergen>();
  const unknown = new Set<string>();
  // "peanut, soy" is two allergies, and "nut allergy" or "gluten free" name the allergen first.
  for (const raw of words.flatMap((w) => w.split(/[,;/&]| and /i))) {
    const word = raw.toLowerCase().replace(/[^\p{L}\p{N} _-]/gu, "").trim().replace(/[ -]+/g, "_")
      .replace(/^(i_am_|im_)?(allergic|allergy|intolerant)_to_/, "")
      .replace(/_(allergy|allergies|allergic|free|intolerance|intolerant)$/, "").replace(/^no_|_products?$/g, "").slice(0, 30);
    if (NOTHING.has(word)) continue;
    const singular = word.replace(/s$/, "");
    const hit = [word, singular].find((w) => isKnown(w) || Object.hasOwn(ALIASES, w)) ?? word;
    for (const name of Object.hasOwn(ALIASES, hit) ? ALIASES[hit] : [hit]) {
      if (isKnown(name)) known.add(name);
      else unknown.add(name);
    }
  }
  return { known: [...known].sort(), unknown: [...unknown].sort() };
}

export type Eater = { diet: Diet; allergens: Allergen[]; unverified: string[] };
export type Food = { name: string; vegType: VegType; jainFriendly: boolean; allergens: Allergen[] };

export function dietAllows(diet: Diet, food: Food): boolean {
  if (diet === "nonveg") return true;
  if (diet === "eggetarian") return food.vegType !== "nonveg";
  return food.vegType === "veg" && (diet === "veg" || food.jainFriendly);
}

/** Empty list means safe. Entries look like "diet:veg", "allergen:soy", "unverifiable:sesame". */
export function violations(eater: Eater, food: Food): string[] {
  const out = dietAllows(eater.diet, food) ? [] : [`diet:${eater.diet}`];
  for (const a of eater.allergens) if (food.allergens.includes(a)) out.push(`allergen:${a}`);
  for (const word of eater.unverified) {
    // Fish has no allergen tag, but every fish dish says so in its name.
    if (word !== "fish") out.push(`unverifiable:${word}`);
    else if (/fish/i.test(food.name)) out.push("allergen:fish");
  }
  return out;
}

export const violationCode = (reasons: string[]) =>
  reasons[0].startsWith("diet:") ? "DIET_VIOLATION"
  : reasons[0].startsWith("allergen:") ? "ALLERGEN_VIOLATION"
  : "ALLERGEN_UNVERIFIABLE";
