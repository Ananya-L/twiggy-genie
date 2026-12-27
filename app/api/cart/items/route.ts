import { commerce } from "@/lib/api";
import { addToCart } from "@/lib/commerce/cart";
import { readBody } from "@/lib/http";
import { inputs } from "@/lib/mcp/schemas";

// Add a dish, or change its quantity with mode "set".
export async function POST(request: Request) {
  const body = await readBody(request, inputs.add_to_cart);
  if ("response" in body) return body.response;
  const { dish_id, quantity, mode, replace_cart, avoid_allergens, max_total } = body.data;
  return commerce(request, (db, userId) =>
    addToCart(db, userId, { dishId: dish_id, quantity, mode, replaceCart: replace_cart, avoidAllergens: avoid_allergens, maxTotal: max_total }));
}
