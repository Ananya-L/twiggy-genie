import { eq } from "drizzle-orm";
import { getDb } from "@/db";
import { users } from "@/db/schema";
import { parseCity } from "@/lib/commerce/geo";
import { error } from "@/lib/http";
import { sessionUser } from "@/lib/session";
import { weatherFor } from "@/lib/weather";

export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const [user] = await getDb().select({ city: users.city }).from(users).where(eq(users.id, userId));
  const city = user && parseCity(user.city);
  return Response.json({ weather: city ? await weatherFor(city) : null });
}
