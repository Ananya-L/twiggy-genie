import { commerce } from "@/lib/api";
import { cancelOrder } from "@/lib/commerce/orders";

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return commerce(request, (db, userId) => cancelOrder(db, userId, id));
}
