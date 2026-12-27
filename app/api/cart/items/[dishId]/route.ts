import { commerce } from "@/lib/api";
import { addToCart } from "@/lib/commerce/cart";

export async function DELETE(request: Request, { params }: { params: Promise<{ dishId: string }> }) {
  const { dishId } = await params;
  return commerce(request, (db, userId) => addToCart(db, userId, { dishId, quantity: 0, mode: "set" }));
}
