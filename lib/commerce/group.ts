// Group orders. Friends add dishes through a shared link; each line is checked against that friend's own rules.
// The host previews and places. Carts, the MCP tools and Genie are not involved.
import { createHash, randomBytes } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { Db } from "../../db/index";
import { dishes, groupItems, groups, orderItems, orders, restaurants, confirmations, type Allergen, type Diet } from "../../db/schema";
import { getUser, lockCart, SECOND_CONFIRMATION_ABOVE, type Tx } from "./cart";
import { etaMinutes } from "./geo";
import { closeOpen, issue } from "./orders";
import { violationCode, violations } from "./safety";

export const MAX_GROUP_LINES = 40;
const HOURS_OPEN = 2;
const isUuid = (value: string) => /^[0-9a-f]{8}-([0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

const no = (code: string, message: string, extra: object = {}) => ({ ok: false as const, code, message, ...extra });
const GONE = () => no("NOT_FOUND", "This group order does not exist or has ended.");

export async function createGroup(db: Db, hostId: string, restaurantId: string) {
  const host = await getUser(db, hostId);
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, restaurantId));
  if (!r) return no("NOT_FOUND", "No such restaurant.");
  if (!r.isOpen) return no("RESTAURANT_CLOSED", "That restaurant is closed.");
  if (r.city !== host.city) return no("OUT_OF_CITY", "That restaurant does not deliver to you.");
  const code = randomBytes(12).toString("base64url");
  await db.insert(groups).values({ code, hostId, restaurantId, expiresAt: sql`now() + make_interval(hours => ${HOURS_OPEN})` });
  return { ok: true as const, code };
}

async function find(db: Db | Tx, code: string, lock = false) {
  const query = db.select({
    group: groups,
    expired: sql<boolean>`${groups.expiresAt} <= now()`,
  }).from(groups).where(eq(groups.code, code.slice(0, 40)));
  const [row] = lock ? await query.for("update") : await query;
  return row && { ...row.group, expired: row.expired };
}

async function lines(db: Db | Tx, groupId: string) {
  const rows = await db.select({ item: groupItems, dish: dishes }).from(groupItems)
    .innerJoin(dishes, eq(dishes.id, groupItems.dishId))
    .where(eq(groupItems.groupId, groupId)).orderBy(asc(groupItems.member), asc(groupItems.id));
  return rows.map(({ item, dish }) => ({
    id: item.id, member: item.member, diet: item.diet, allergens: item.allergens,
    dish_id: dish.id, name: dish.name, quantity: item.quantity, unit_price: dish.price,
    line_total: dish.price * item.quantity, prep: dish.prepMinutes,
    problems: violations({ diet: item.diet, allergens: item.allergens, unverified: [] }, dish),
  }));
}

/** What anyone with the link may see: no host address, email or profile. */
export async function viewGroup(db: Db, code: string, viewerId?: string) {
  const group = await find(db, code);
  if (!group) return GONE();
  const [r] = await db.select().from(restaurants).where(eq(restaurants.id, group.restaurantId));
  const menu = await db.select().from(dishes).where(eq(dishes.restaurantId, r.id)).orderBy(asc(dishes.id));
  const items = await lines(db, group.id);
  return {
    ok: true as const,
    restaurant_name: r.name,
    is_host: viewerId === group.hostId,
    ended: group.expired || group.orderId !== null,
    order_id: viewerId === group.hostId ? group.orderId : null,
    items: items.map(({ prep: _prep, ...line }) => line),
    total: items.reduce((sum, i) => sum + i.line_total, 0),
    menu: menu.map((d) => ({ dish_id: d.id, name: d.name, price: d.price, veg_type: d.vegType, jain_friendly: d.jainFriendly, allergens: d.allergens })),
  };
}

export type Joining = { member: string; diet: Diet; allergens: Allergen[]; dishId: string; quantity: number };

export function addToGroup(db: Db, code: string, line: Joining) {
  return db.transaction(async (tx) => {
    const group = await find(tx, code, true);
    if (!group || group.expired || group.orderId) return GONE();
    const [dish] = await tx.select().from(dishes).where(and(eq(dishes.id, line.dishId), eq(dishes.restaurantId, group.restaurantId)));
    if (!dish) return no("NOT_FOUND", "That dish is not on this menu.");
    const problems = violations({ diet: line.diet, allergens: line.allergens, unverified: [] }, dish);
    if (problems.length) return no(violationCode(problems), "That dish breaks your diet or allergies.", { reasons: problems });
    const [{ count }] = await tx.select({ count: sql<number>`count(*)`.mapWith(Number) }).from(groupItems).where(eq(groupItems.groupId, group.id));
    if (count >= MAX_GROUP_LINES) return no("GROUP_FULL", "This group order is full.");
    await tx.insert(groupItems).values({
      groupId: group.id, member: line.member, diet: line.diet, allergens: line.allergens, dishId: dish.id, quantity: line.quantity,
    });
    return { ok: true as const };
  });
}

export function removeFromGroup(db: Db, code: string, hostId: string, lineId: string) {
  return db.transaction(async (tx) => {
    const group = await find(tx, code, true);
    if (!group || group.hostId !== hostId || group.orderId || !isUuid(lineId)) return GONE();
    await tx.delete(groupItems).where(and(eq(groupItems.id, lineId), eq(groupItems.groupId, group.id)));
    return { ok: true as const };
  });
}

/** Everything preview and place agree on, read under both locks. */
async function bill(tx: Tx, code: string, hostId: string) {
  await lockCart(tx, hostId); // confirmations are one-per-user, so they share the cart's lock
  const group = await find(tx, code, true);
  if (!group || group.hostId !== hostId) return GONE();
  if (group.orderId) return no("GROUP_ORDERED", "This group order was already placed.", { order_id: group.orderId });
  if (group.expired) return GONE();
  const host = await getUser(tx, hostId);
  const [r] = await tx.select().from(restaurants).where(eq(restaurants.id, group.restaurantId));
  const items = await lines(tx, group.id);
  if (!items.length) return no("CART_EMPTY", "Nobody has added a dish yet.");
  if (!r.isOpen) return no("RESTAURANT_CLOSED", "That restaurant is closed.");
  if (r.city !== host.city) return no("OUT_OF_CITY", "That restaurant does not deliver to you.");
  const bad = items.find((i) => i.problems.length);
  if (bad) return no(violationCode(bad.problems), `${bad.name} breaks ${bad.member}'s diet or allergies.`);
  const total = items.reduce((sum, i) => sum + i.line_total, 0);
  const reasons: ("over_2000" | "over_budget")[] = [];
  if (total > SECOND_CONFIRMATION_ABOVE) reasons.push("over_2000");
  if (host.budget !== null && total > host.budget) reasons.push("over_budget");
  const eta = etaMinutes(Math.max(...items.map((i) => i.prep)), r, host);
  const fingerprint = createHash("sha256").update(JSON.stringify({
    group: group.id,
    items: items.map((i) => [i.id, i.dish_id, i.quantity, i.unit_price, i.member, i.diet, i.allergens]),
    address: [host.address, host.city, host.lat, host.lng], budget: host.budget,
  })).digest("hex");
  return { ok: true as const, group, host, restaurant: r, items, total, reasons, eta, fingerprint };
}

export function previewGroup(db: Db, code: string, hostId: string) {
  return db.transaction(async (tx) => {
    const b = await bill(tx, code, hostId);
    if (!b.ok) return b;
    const confirmation = await issue(tx, hostId, b.fingerprint, b.total, 1);
    return {
      ok: true as const, confirmation_id: confirmation.id, total: b.total, eta_minutes: b.eta,
      address: b.host.address, requires_second_confirmation: b.reasons.length > 0, reasons: b.reasons,
    };
  });
}

export function placeGroup(db: Db, code: string, hostId: string, confirmationId: string) {
  return db.transaction(async (tx) => {
    const b = await bill(tx, code, hostId);
    if (!b.ok) return b;
    const invalid = no("CONFIRMATION_INVALID", "Preview the group order again.");
    if (!isUuid(confirmationId)) return invalid;
    const [confirmation] = await tx.select({
      stage: confirmations.stage, fingerprint: confirmations.fingerprint, closedAt: confirmations.closedAt,
      expired: sql<boolean>`${confirmations.expiresAt} <= now()`,
    }).from(confirmations).where(and(eq(confirmations.id, confirmationId), eq(confirmations.userId, hostId)));
    if (!confirmation || confirmation.closedAt || confirmation.expired) return invalid;
    if (confirmation.fingerprint !== b.fingerprint) return no("CART_CHANGED", "The group order changed. Preview it again.");
    if (confirmation.stage === 1 && b.reasons.length) {
      const next = await issue(tx, hostId, b.fingerprint, b.total, 2);
      return { ok: true as const, order_placed: false, confirmation_id: next.id, total: b.total, reasons: b.reasons };
    }
    await closeOpen(tx, hostId);
    const [order] = await tx.insert(orders).values({
      userId: hostId, confirmationId, restaurantId: b.restaurant.id, address: b.host.address, total: b.total, etaMinutes: b.eta,
    }).returning();
    // One row per dish on the order, however many friends picked it.
    await tx.insert(orderItems).values([...Map.groupBy(b.items, (i) => i.dish_id).values()].map((same) => ({
      orderId: order.id, dishId: same[0].dish_id, name: same[0].name, unitPrice: same[0].unit_price,
      quantity: same.reduce((sum, i) => sum + i.quantity, 0),
    })));
    await tx.update(groups).set({ orderId: order.id }).where(eq(groups.id, b.group.id));
    return { ok: true as const, order_placed: true, order_id: order.id, confirmation_id: null, total: b.total, reasons: [] };
  });
}
