import { commerce } from "@/lib/api";
import { searchRestaurants } from "@/lib/commerce/search";
import { error } from "@/lib/http";
import { inputs, searchFilters } from "@/lib/mcp/schemas";

export const dynamic = "force-dynamic";

// GET /api/restaurants?cuisine=&veg=true&max_price=&min_rating=&max_eta_minutes=&city=&open_now=
export async function GET(request: Request) {
  const query: Record<string, unknown> = Object.fromEntries(new URL(request.url).searchParams);
  for (const key of ["veg", "open_now"]) if (key in query) query[key] = query[key] === "true";
  if (typeof query.exclude_allergens === "string") query.exclude_allergens = query.exclude_allergens.split(",");
  const args = inputs.search_restaurants.safeParse(query);
  if (!args.success) return error(400, "Unknown or invalid filter.");
  return commerce(request, (db, userId) => searchRestaurants(db, userId, searchFilters(args.data)));
}
