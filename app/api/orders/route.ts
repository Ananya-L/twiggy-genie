import { z } from "zod";
import { commerce } from "@/lib/api";
import { listOrders, MAX_LATER_MINUTES, placeOrder } from "@/lib/commerce/orders";
import { readBody } from "@/lib/http";
import { inputs } from "@/lib/mcp/schemas";

export const dynamic = "force-dynamic";

const place = inputs.place_order.extend({ later_minutes: z.number().int().min(0).max(MAX_LATER_MINUTES).optional(), use_wallet: z.boolean().optional() });

export async function GET(request: Request) {
  return commerce(request, listOrders);
}

// Placing needs the confirmation id from POST /api/orders/preview, exactly like the MCP tool.
export async function POST(request: Request) {
  const body = await readBody(request, place);
  if ("response" in body) return body.response;
  return commerce(request, (db, userId) => placeOrder(db, userId, body.data.confirmation_id, body.data.later_minutes, body.data.use_wallet));
}
