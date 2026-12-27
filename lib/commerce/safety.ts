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
  // Hindi and Hinglish.
  doodh: ["dairy"], dudh: ["dairy"], mungfali: ["peanut"], moongfali: ["peanut"], gehu: ["gluten"], gehun: ["gluten"],
  jhinga: ["shellfish"], jheenga: ["shellfish"], ande: ["egg"], anday: ["egg"], machli: ["fish"], machhli: ["fish"],
  "मूंगफली": ["peanut"], "दूध": ["dairy"], "अंडा": ["egg"], "गेहूं": ["gluten"],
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
    const word = raw.toLowerCase().replace(/[^\p{L}\p{M}\p{N} _-]/gu, "").trim().replace(/[ -]+/g, "_")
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

// Real allergies the menu has no tag for. Keeping them blocks every dish rather than ignoring them.
const UNTAGGED = new Set(["fish", "sesame", "mustard", "mushroom", "onion", "garlic", "coconut", "corn", "lupin", "celery", "sulphite", "sulphites"]);

/** The allergen a word or pair of words names, if it names one. */
const named = (word: string) => {
  const { known, unknown } = normalizeAllergens([word]);
  return [...known, ...unknown.filter((w) => UNTAGGED.has(w))];
};

/**
 * Allergies said in a chat message, found by code so they do not depend on the model passing them on.
 * Only words that name a real allergen count, so ordinary food talk adds nothing.
 */
export function statedAllergens(message: string): string[] {
  const text = message.toLowerCase().replace(/['\u2019]/g, "")
    .replace(/\bal{1,2}erg(ic|ik|y|ies)\b/g, (_, end) => `allerg${end === "ik" ? "ic" : end}`)
    // Saying there is no such allergy must not create one.
    .replace(/\b(not|never|isnt) allergic to [^.,;!?]+/g, " ")
    .replace(/\bno (known )?([a-z]+ )?allerg(y|ies)\b/g, " ");
  const found = new Set<string>();
  const add = (words: string[]) => words.forEach((w) => found.add(w));
  // "allergic to peanuts, milk and eggs": read the list and stop at the first item that is not an allergen.
  for (const [, rest] of text.matchAll(/allergic to ([^.;!?]+)/g)) {
    for (const item of rest.split(/,|&| and | or | aur /)) {
      const [first = "", second = ""] = item.trim().split(/\s+/);
      const pair = second ? named(`${first} ${second}`) : [];
      const hit = pair.length ? pair : named(first);
      if (!hit.length) break;
      add(hit);
      if (item.trim().split(/\s+/).length > (pair.length ? 2 : 1)) break;
    }
  }
  // "peanut and dairy allergy", "mungfali se allergy".
  for (const [, list] of text.matchAll(/((?:[\p{L}\p{M}]+(?:, | and | aur ))*(?:tree |ground )?[\p{L}\p{M}]+)(?: se)? allerg/gu)) {
    for (const word of list.split(/, | and | aur /)) add(named(word));
  }
  // "no peanuts", "without egg". Only allergen names here: "no paneer" is a taste, not a dairy allergy.
  for (const [, word] of text.matchAll(/\b(?:no|without|avoid|bina) (peanuts?|tree ?nuts?|nuts?|dairy|milk|gluten|soya?|eggs?|shellfish|seafood|mungfali)\b/g)) add(named(word));
  return [...found].sort();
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
