import { commerce } from "@/lib/api";
import { trackOrder } from "@/lib/commerce/orders";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return commerce(request, (db, userId) => trackOrder(db, userId, id));
}
