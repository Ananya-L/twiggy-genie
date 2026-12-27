import { getDb } from "@/db";
import { trackOrder } from "@/lib/commerce/orders";
import { error } from "@/lib/http";
import { sessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const DONE = ["DELIVERED", "CANCELLED"];
const RECENT_MS = 15 * 60_000;

// Server-sent events: the latest order, sent again each time its status changes.
export async function GET(request: Request) {
  const userId = await sessionUser(request);
  if (!userId) return error(401, "Sign in first.");
  const db = getDb();
  const encoder = new TextEncoder();
  let open = true;

  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) => open && controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      let last = "";
      while (open && !request.signal.aborted) {
        const order = await trackOrder(db, userId);
        const stale = order.ok && DONE.includes(order.status) && Date.now() - Date.parse(order.placed_at) > RECENT_MS;
        if (!order.ok || stale) { send(null); break; }
        if (order.status !== last) send(order);
        last = order.status;
        if (DONE.includes(last)) break;
        await new Promise((resolve) => setTimeout(resolve, 5000));
      }
      if (open) controller.close();
      open = false;
    },
    cancel() { open = false; },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-cache, no-transform" } });
}
