import { commerce } from "@/lib/api";
import { previewOrder } from "@/lib/commerce/orders";

export async function POST(request: Request) {
  return commerce(request, previewOrder);
}
