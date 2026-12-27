import { expect, test } from "vitest";
import { normalizeAllergens, statedAllergens } from "../lib/commerce/safety";
import { isPlainNo, isPlainYes } from "../lib/genie/gate";
import { statedLimit } from "../lib/genie/limit";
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

test("allergies said in chat are found by code, and food talk adds none", () => {
  const cases: [string, string[]][] = [
    ["I am allergic to peanuts", ["peanut"]],
    ["I'm allergic to peanuts, milk and eggs", ["dairy", "egg", "peanut"]],
    ["allergic to peanuts, get me a paneer dosa", ["peanut"]],
    ["I have a peanut and dairy allergy", ["dairy", "peanut"]],
    ["mujhe mungfali se allergy hai", ["peanut"]],
    ["allergic to tree nuts", ["tree_nut"]],
    ["something spicy, no peanuts", ["peanut"]],
    ["seafood allergy", ["fish", "shellfish"]],
    ["\u092e\u0942\u0902\u0917\u092b\u0932\u0940 se allergy", ["peanut"]],
    ["no paneer today", []],
    ["I am not allergic to peanuts", []],
    ["I have no peanut allergy", []],
    ["paneer butter masala for two", []],
    ["milk shake please", []],
    ["i am alergic to peanuts", ["peanut"]],
    ["allergik to milk", ["dairy"]],
    ["allergic to sesame", ["sesame"]],
    ["allergic to that", []],
  ];
  for (const [said, tags] of cases) expect(statedAllergens(said), said).toEqual(tags);
});

test("a typed price limit is money, not minutes", () => {
  expect([statedLimit("something under Rs 300"), statedLimit("300 ke andar"), statedLimit("below \u20b9450")]).toEqual([300, 300, 450]);
  expect([statedLimit("in under 30 minutes"), statedLimit("less than 15 min"), statedLimit("two dosas")]).toEqual([0, 0, 0]);
});

test("only a bare no refuses the preview", () => {
  for (const no of ["no", "No thanks.", "nahi", "don't order it", "cancel"]) expect(isPlainNo(no), no).toBe(true);
  for (const other of ["no onions please", "no, make it two", "yes", "nahi, dosa chahiye"]) expect(isPlainNo(other), other).toBe(false);
});
