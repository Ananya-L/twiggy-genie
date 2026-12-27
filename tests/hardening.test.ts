import { expect, test } from "vitest";
import { normalizeAllergens } from "../lib/commerce/safety";
import { isPlainYes } from "../lib/genie/gate";
import { inputs } from "../lib/mcp/schemas";
import { profileSchema } from "../lib/profile";

test("everyday allergy spellings map to known tags", () => {
  for (const word of ["dairy products", "milk products", "shell fish", "sea food", "soy beans", "peanut butter", "no peanuts"]) {
    // "fish" has no tag in the data and is matched by dish name, by design.
    expect(normalizeAllergens([word]).unknown.filter((w) => w !== "fish"), word).toEqual([]);
  }
});

test("whole phrases name the allergy, and saying there is none blocks nothing", () => {
  for (const [said, tag] of [["allergic to peanuts", "peanut"], ["I am allergic to milk", "dairy"], ["intolerant to lactose", "dairy"], ["allergy to cashews", "tree_nut"]]) {
    expect(normalizeAllergens([said]), said).toEqual({ known: [tag], unknown: [] });
  }
  for (const none of ["none known", "no known allergies", "no allergies", "nil"]) expect(normalizeAllergens([none]), none).toEqual({ known: [], unknown: [] });
  expect(normalizeAllergens(["allergic to sesame"]).unknown).toEqual(["sesame"]);
});

test("the token profile accepts likely shapes and still rejects nonsense", () => {
  const base = { diet: "Non-Vegetarian", city: "Pune" };
  expect(profileSchema.parse({ ...base, allergens: null, budget: "500" })).toMatchObject({ diet: "nonveg", allergens: [], budget: 500 });
  expect(profileSchema.parse({ ...base, allergens: "peanut" }).allergens).toEqual(["peanut"]);
  expect(profileSchema.safeParse({ ...base, budget: 0.5 }).success).toBe(false);
  expect(profileSchema.safeParse({ ...base, diet: "vegan" }).success).toBe(false);
});

test("tool inputs forgive types, not keys", () => {
  expect(inputs.add_to_cart.parse({ dish_id: "D0001", restaurant_id: "R001", quantity: "2" }).quantity).toBe(2);
  expect(inputs.add_to_cart.parse({ dish_id: "D0001" }).quantity).toBe(1);
  expect(inputs.add_to_cart.safeParse({ dish_id: "D0001", quantity: null }).success).toBe(false);
  expect(inputs.add_to_cart.safeParse({ dish_id: "D0001", qty: 2 }).success).toBe(false);
  expect(inputs.search_restaurants.parse({ diet: "Vegetarian", max_price: "300" })).toEqual({ diet: "veg", max_price: 300 });
  expect(inputs.search_restaurants.parse({ open_now: "true", exclude_allergens: "peanut" })).toEqual({ open_now: true, exclude_allergens: ["peanut"] });
});

test("more ways to say yes, still nothing with a change in it", () => {
  for (const yes of ["confirm order", "confirm the order", "yes confirm the order", "yes go ahead and place it"]) expect(isPlainYes(yes), yes).toBe(true);
  for (const no of ["confirm order but make it two", "order something else", "the order"]) expect(isPlainYes(no), no).toBe(false);
});
