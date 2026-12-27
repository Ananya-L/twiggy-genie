import { commerce } from "@/lib/api";
import { listOrders, placeOrder } from "@/lib/commerce/orders";
import { readBody } from "@/lib/http";
import { inputs } from "@/lib/mcp/schemas";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  return commerce(request, listOrders);
}

// Placing needs the confirmation id from POST /api/orders/preview, exactly like the MCP tool.
export async function POST(request: Request) {
  const body = await readBody(request, inputs.place_order);
  if ("response" in body) return body.response;
  return commerce(request, (db, userId) => placeOrder(db, userId, body.data.confirmation_id));
}
