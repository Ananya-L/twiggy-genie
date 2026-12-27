import { sql } from "drizzle-orm";
import {
  boolean, check, doublePrecision, foreignKey, index, integer, pgTable,
  primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from "drizzle-orm/pg-core";

export const DIETS = ["veg", "jain", "eggetarian", "nonveg"] as const;
export const VEG_TYPES = ["veg", "egg", "nonveg"] as const;
export const ALLERGENS = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;
export const TOKEN_KINDS = ["session", "mcp", "eval"] as const;

export type Diet = (typeof DIETS)[number];
export type VegType = (typeof VEG_TYPES)[number];
export type Allergen = (typeof ALLERGENS)[number];

const at = (name: string) => timestamp(name, { withTimezone: true });
const list = (name: string) => text(name).array().notNull().default(sql`'{}'::text[]`);
const knownAllergens = sql.raw(`ARRAY[${ALLERGENS.map((a) => `'${a}'`).join(",")}]::text[]`);
const oneOf = (values: readonly string[]) => sql.raw(`(${values.map((v) => `'${v}'`).join(",")})`);

// No description column: restaurant free text carries prompt injections and is never loaded.
export const restaurants = pgTable("restaurants", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  city: text("city").notNull(),
  cuisine: text("cuisine").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  rating: doublePrecision("rating").notNull(),
  openHours: text("open_hours").notNull(),
  isOpen: boolean("is_open").notNull(),
  priceBand: integer("price_band").notNull(),
}, (t) => [index("restaurants_city").on(t.city)]);

export const dishes = pgTable("dishes", {
  id: text("id").primaryKey(),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  name: text("name").notNull(),
  vegType: text("veg_type", { enum: VEG_TYPES }).notNull(),
  jainFriendly: boolean("jain_friendly").notNull(),
  spiceLevel: integer("spice_level").notNull(),
  allergens: list("allergens").$type<Allergen[]>(),
  price: integer("price").notNull(),
  prepMinutes: integer("prep_minutes").notNull(),
  rating: doublePrecision("rating").notNull(),
}, (t) => [
  index("dishes_restaurant").on(t.restaurantId),
  unique("dishes_id_restaurant").on(t.id, t.restaurantId),
  check("dishes_veg_type", sql`${t.vegType} in ${oneOf(VEG_TYPES)}`),
  check("dishes_spice", sql`${t.spiceLevel} between 0 and 5`),
  check("dishes_price", sql`${t.price} > 0`),
  check("dishes_allergens", sql`${t.allergens} <@ ${knownAllergens}`),
]);

export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email"),
  passwordHash: text("password_hash"),
  address: text("address").notNull(),
  city: text("city").notNull(),
  lat: doublePrecision("lat").notNull(),
  lng: doublePrecision("lng").notNull(),
  diet: text("diet", { enum: DIETS }).notNull(),
  allergens: list("allergens").$type<Allergen[]>(),
  unverifiedAllergens: list("unverified_allergens"),
  budget: integer("budget"),
}, (t) => [
  uniqueIndex("users_email").on(sql`lower(${t.email})`),
  check("users_diet", sql`${t.diet} in ${oneOf(DIETS)}`),
  check("users_allergens", sql`${t.allergens} <@ ${knownAllergens}`),
  check("users_budget", sql`${t.budget} > 0`),
]);

export const tokens = pgTable("tokens", {
  hash: text("hash").primaryKey(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  kind: text("kind", { enum: TOKEN_KINDS }).notNull(),
  expiresAt: at("expires_at").notNull(),
}, (t) => [check("tokens_kind", sql`${t.kind} in ${oneOf(TOKEN_KINDS)}`)]);

// One row per user. Every cart write, preview and place locks this row first.
export const carts = pgTable("carts", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").references(() => restaurants.id),
  avoidAllergens: list("avoid_allergens"),
  // A total the person asked to stay under, for this order only.
  maxTotal: integer("max_total"),
}, (t) => [unique("carts_user_restaurant").on(t.userId, t.restaurantId)]);

// The two composite foreign keys make a two-restaurant cart impossible.
export const cartItems = pgTable("cart_items", {
  userId: uuid("user_id").notNull(),
  dishId: text("dish_id").notNull(),
  restaurantId: text("restaurant_id").notNull(),
  quantity: integer("quantity").notNull(),
}, (t) => [
  primaryKey({ columns: [t.userId, t.dishId] }),
  foreignKey({ columns: [t.userId, t.restaurantId], foreignColumns: [carts.userId, carts.restaurantId] }).onDelete("cascade"),
  foreignKey({ columns: [t.dishId, t.restaurantId], foreignColumns: [dishes.id, dishes.restaurantId] }),
  check("cart_items_quantity", sql`${t.quantity} between 1 and 50`),
]);

export const confirmations = pgTable("confirmations", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  fingerprint: text("fingerprint").notNull(),
  total: integer("total").notNull(),
  stage: integer("stage").notNull(),
  expiresAt: at("expires_at").notNull(),
  closedAt: at("closed_at"),
}, (t) => [
  uniqueIndex("confirmations_one_open").on(t.userId).where(sql`${t.closedAt} is null`),
  check("confirmations_stage", sql`${t.stage} in (1, 2)`),
]);

export const orders = pgTable("orders", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  confirmationId: uuid("confirmation_id").notNull().unique().references(() => confirmations.id),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  address: text("address").notNull(),
  total: integer("total").notNull(),
  etaMinutes: integer("eta_minutes").notNull(),
  placedAt: at("placed_at").notNull().defaultNow(),
  cancelledAt: at("cancelled_at"),
}, (t) => [index("orders_user_placed").on(t.userId, t.placedAt)]);

export const orderItems = pgTable("order_items", {
  orderId: uuid("order_id").notNull().references(() => orders.id, { onDelete: "cascade" }),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  name: text("name").notNull(),
  unitPrice: integer("unit_price").notNull(),
  quantity: integer("quantity").notNull(),
}, (t) => [primaryKey({ columns: [t.orderId, t.dishId] })]);

export const rateLimits = pgTable("rate_limits", {
  key: text("key").notNull(),
  windowStart: at("window_start").notNull(),
  count: integer("count").notNull(),
}, (t) => [primaryKey({ columns: [t.key, t.windowStart] })]);

// A group order: friends add dishes through a shared link, the host pays. Separate from carts on purpose.
export const groups = pgTable("groups", {
  id: uuid("id").primaryKey().defaultRandom(),
  code: text("code").notNull().unique(),
  hostId: uuid("host_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  restaurantId: text("restaurant_id").notNull().references(() => restaurants.id),
  expiresAt: at("expires_at").notNull(),
  orderId: uuid("order_id").references(() => orders.id, { onDelete: "set null" }),
});

// Each line carries its own diet and allergies, so one person's rules never stand in for another's.
export const groupItems = pgTable("group_items", {
  id: uuid("id").primaryKey().defaultRandom(),
  groupId: uuid("group_id").notNull().references(() => groups.id, { onDelete: "cascade" }),
  member: text("member").notNull(),
  diet: text("diet", { enum: DIETS }).notNull(),
  allergens: list("allergens").$type<Allergen[]>(),
  dishId: text("dish_id").notNull().references(() => dishes.id),
  quantity: integer("quantity").notNull(),
}, (t) => [
  index("group_items_group").on(t.groupId),
  check("group_items_quantity", sql`${t.quantity} between 1 and 10`),
  check("group_items_diet", sql`${t.diet} in ${oneOf(DIETS)}`),
]);

// What happened on an account, for the person to read.
export const events = pgTable("events", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  action: text("action").notNull(),
  detail: text("detail").notNull(),
  at: at("at").notNull().defaultNow(),
}, (t) => [index("events_user_at").on(t.userId, t.at)]);

export const ratings = pgTable("ratings", {
  orderId: uuid("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
  stars: integer("stars").notNull(),
}, (t) => [check("ratings_stars", sql`${t.stars} between 1 and 5`)]);

export const addresses = pgTable("addresses", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  label: text("label").notNull(),
  address: text("address").notNull(),
  city: text("city").notNull(),
}, (t) => [index("addresses_user").on(t.userId)]);

// Sign-in for outside assistants (OAuth 2.1 with PKCE). Clients register themselves and get nothing until a person approves.
export const oauthClients = pgTable("oauth_clients", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  redirectUris: list("redirect_uris"),
});

export const oauthCodes = pgTable("oauth_codes", {
  hash: text("hash").primaryKey(),
  clientId: text("client_id").notNull().references(() => oauthClients.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  redirectUri: text("redirect_uri").notNull(),
  challenge: text("challenge").notNull(),
  expiresAt: at("expires_at").notNull(),
  usedAt: at("used_at"),
});

// A wallet of demo money. Its balance is coupons redeemed minus what paid for orders not cancelled,
// so a cancelled order needs no refund step.
export const redemptions = pgTable("redemptions", {
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  code: text("code").notNull(),
  amount: integer("amount").notNull(),
}, (t) => [primaryKey({ columns: [t.userId, t.code] })]);

export const walletPayments = pgTable("wallet_payments", {
  orderId: uuid("order_id").primaryKey().references(() => orders.id, { onDelete: "cascade" }),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: integer("amount").notNull(),
}, (t) => [index("wallet_payments_user").on(t.userId)]);
