import { z } from "zod";
import { DIETS } from "../../db/schema";
import { DIET_SPELLINGS } from "../profile";

const id = z.string().min(1).max(64);
const words = z.preprocess((v) => (typeof v === "string" ? v.split(",") : v), z.array(z.string().max(40)).max(20));
const flag = z.preprocess((v) => (v === "true" ? true : v === "false" ? false : v), z.boolean());

// Some clients send numbers as text and diets in their own spelling.
const num = <S extends z.ZodType>(schema: S) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v), schema);
const diet = z.preprocess((v) => (typeof v === "string" ? (DIET_SPELLINGS[v.trim().toLowerCase()] ?? v) : v), z.enum(DIETS));

// Strict inputs: a wrong key such as "qty" is an error, not a silent default.
export const inputs = {
  search_restaurants: z.strictObject({
    query: z.string().max(100).optional().describe("Words from a dish, restaurant or cuisine name"),
    cuisine: z.string().max(40).optional(),
    diet: diet.optional().describe("Narrows the profile diet, never widens it"),
    veg: flag.optional().describe("Same as diet: veg"),
    max_price: num(z.number().positive()).optional().describe("Highest price of one dish, in rupees"),
    min_rating: num(z.number().min(0).max(5)).optional(),
    max_eta_minutes: num(z.number().positive()).optional().describe("Preparation plus travel"),
    min_spice: num(z.number().int().min(0).max(5)).optional(),
    max_spice: num(z.number().int().min(0).max(5)).optional(),
    exclude_allergens: words.optional(),
    city: z.string().max(40).optional().describe("Defaults to the user's city"),
    open_now: flag.optional().describe("Default true"),
  }),
  get_menu: z.strictObject({ restaurant_id: id }),
  add_to_cart: z.strictObject({
    dish_id: id,
    restaurant_id: id.optional().describe("Not needed: the dish id already names its restaurant"),
    quantity: num(z.number().int().min(0).max(50)).default(1),
    mode: z.enum(["add", "set"]).default("add").describe("set replaces the quantity; set 0 removes the dish"),
    replace_cart: flag.optional().describe("Empty a cart from another restaurant. Ask the user first"),
    avoid_allergens: words.optional().describe("Allergies the user mentioned in this conversation"),
    max_total: num(z.number().positive()).optional().describe("A total the user asked to stay under. Above it needs a second yes"),
  }),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject({
    max_total: num(z.number().positive()).optional().describe("A total the user asked to stay under. Above it needs a second yes"),
  }),
  place_order: z.strictObject({ confirmation_id: id }),
  track_order: z.strictObject({ order_id: id.optional().describe("Defaults to the latest order") }),
  cancel_order: z.strictObject({ order_id: id }),
};

/** Turns the public argument names into the filters used by lib/commerce. */
export const searchFilters = (a: z.output<typeof inputs.search_restaurants>) => ({
  query: a.query, cuisine: a.cuisine, diet: a.veg && a.diet !== "jain" ? ("veg" as const) : a.diet, maxPrice: a.max_price,
  minRating: a.min_rating, maxEtaMinutes: a.max_eta_minutes, minSpice: a.min_spice, maxSpice: a.max_spice,
  excludeAllergens: a.exclude_allergens, city: a.city, openNow: a.open_now,
});

const item = z.looseObject({ dish_id: z.string(), name: z.string(), quantity: z.number(), unit_price: z.number() });
const reasons = z.array(z.string());
const dishFields = {
  dish_id: z.string(), name: z.string(), price: z.number(), spice_level: z.number(), veg_type: z.string(),
  allergens: z.array(z.string()), rating: z.number(), eta_minutes: z.number(),
};
const cart = z.looseObject({
  ok: z.boolean(), restaurant_id: z.string().nullable(), restaurant_name: z.string().nullable(), items: z.array(item),
  total: z.number(), eta_minutes: z.number().nullable(), budget: z.number().nullable(),
  requires_second_confirmation: z.boolean(), reasons, warnings: z.array(z.string()).optional(),
});
const order = z.looseObject({
  ok: z.boolean(), order_id: z.string(), status: z.string(), restaurant_id: z.string(), restaurant_name: z.string(),
  items: z.array(item), total: z.number(), eta_minutes: z.number(), address: z.string(), placed_at: z.string(),
});

export const outputs = {
  search_restaurants: z.looseObject({
    ok: z.boolean(), city: z.string().nullable(), total_matches: z.number(),
    restaurants: z.array(z.looseObject({
      restaurant_id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(), description: z.string(),
      rating: z.number(), price_band: z.number(), is_open: z.boolean(), eta_minutes: z.number(),
      matching_dishes: z.array(z.looseObject(dishFields)),
    })),
    note: z.string().optional(),
  }),
  get_menu: z.looseObject({
    ok: z.boolean(), restaurant_id: z.string(), name: z.string(), city: z.string(), cuisine: z.string(),
    is_open: z.boolean(), delivers_to_you: z.boolean(),
    dishes: z.array(z.looseObject({ ...dishFields, jain_friendly: z.boolean(), allowed: z.boolean(), blocked_reasons: reasons })),
  }),
  add_to_cart: cart,
  view_cart: cart,
  preview_order: z.looseObject({
    ok: z.boolean(), confirmation_id: z.string(), expires_at: z.string(), restaurant_id: z.string(),
    restaurant_name: z.string(), items: z.array(item), total: z.number(), eta_minutes: z.number(), address: z.string(),
    requires_second_confirmation: z.boolean(), reasons,
  }),
  place_order: z.looseObject({
    ok: z.boolean(), status: z.enum(["placed", "needs_second_confirmation"]), order_placed: z.boolean(),
    order_id: z.string().nullable(), confirmation_id: z.string().nullable(), reasons, total: z.number(), message: z.string(),
  }),
  track_order: order,
  cancel_order: order,
};
