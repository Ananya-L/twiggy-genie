import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { carts, users } from "@/db/schema";
import { getUser, lockCart } from "@/lib/commerce/cart";
import { usualOrder } from "@/lib/commerce/orders";
import { error, readBody } from "@/lib/http";
import { profileColumns, profileSchema } from "@/lib/profile";
import { sessionUser } from "@/lib/session";

const view = (u: typeof users.$inferSelect) => ({
  email: u.email, address: u.address, city: u.city, diet: u.diet,
  allergens: [...u.allergens, ...u.unverifiedAllergens], budget: u.budget,
});

export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const db = getDb();
  return Response.json({ ...view(await getUser(db, userId)), usual: await usualOrder(db, userId) });
}

export async function PUT(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const body = await readBody(request, profileSchema);
  if ("response" in body) return body.response;
  // Same lock as the cart, so an edit cannot slip in while an order is being placed.
  const updated = await getDb().transaction(async (tx) => {
    await lockCart(tx, userId);
    // Changing the allergy list is the person restating it, so ones picked up in chat are dropped then, and only then.
    const columns = profileColumns(body.data);
    const before = await getUser(tx, userId);
    const same = String([...before.allergens, ...before.unverifiedAllergens].sort()) ===
      String([...columns.allergens, ...columns.unverifiedAllergens].sort());
    await tx.update(carts).set({ maxTotal: null, ...(same ? {} : { avoidAllergens: [] }) }).where(eq(carts.userId, userId));
    const [user] = await tx.update(users).set(columns).where(eq(users.id, userId)).returning();
    return user;
  });
  return Response.json(view(updated));
}
