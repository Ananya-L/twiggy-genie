import { count } from "drizzle-orm";
import { getDb } from "@/db";
import { dishes, restaurants } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const db = getDb();
    const [r] = await db.select({ n: count() }).from(restaurants);
    const [d] = await db.select({ n: count() }).from(dishes);
    return Response.json({ ok: true, restaurants: r.n, dishes: d.n });
  } catch (error) {
    console.error(error);
    return Response.json({ ok: false }, { status: 503 });
  }
}
