import { useCallback, useEffect, useState } from "react";
import { send } from "./api";

type Order = {
  order_id: string; status: string; restaurant_name: string; total: number; placed_at: string;
  items: { dish_id: string; name: string; quantity: number }[];
};

export function Orders({ onReorder }: { onReorder: () => void }) {
  const [orders, setOrders] = useState<Order[]>();
  const [note, setNote] = useState("");
  const load = useCallback(() => send("/api/orders", "GET").then((d) => setOrders(d.orders)).catch((e) => setNote((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);

  async function cancel(id: string) {
    await fetch(`/api/orders/${id}/cancel`, { method: "POST" }).then((r) => r.json()).then((d) => setNote(d.ok ? "Order cancelled." : d.message));
    void load();
  }

  // Puts the same dishes in the cart. Placing them still needs a preview and a yes.
  async function again(order: Order) {
    setNote("");
    for (const [i, item] of order.items.entries()) {
      const res = await fetch("/api/cart/items", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ dish_id: item.dish_id, quantity: item.quantity, mode: "set", replace_cart: i === 0 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!data.ok) return setNote(data.message ?? "Could not add that order.");
    }
    setNote("In your cart. Review it on the right.");
    onReorder();
  }

  return (
    <section className="pane">
      <h2 className="title">Your orders</h2>
      {note && <p className="notice" role="status">{note}</p>}
      {!orders && <p className="note">Loading…</p>}
      {orders?.length === 0 && <p className="note">No orders yet. Your first one will show here.</p>}
      {orders?.map((o) => (
        <article className="card" key={o.order_id}>
          <div className="row"><strong>{o.restaurant_name}</strong><strong>₹{o.total}</strong></div>
          <p>{o.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
          <div className="row">
            <span className="note">{o.status.replaceAll("_", " ").toLowerCase()} · {new Date(o.placed_at).toLocaleString()}</span>
            <span className="actions">
              <a href={`/orders/${o.order_id}`}>Receipt</a>
              {(o.status === "SCHEDULED" || o.status === "PLACED" || o.status === "ACCEPTED") && <button className="quiet small" onClick={() => cancel(o.order_id)}>Cancel</button>}
              <button className="small" onClick={() => again(o)}>Order again</button>
            </span>
          </div>
        </article>
      ))}
    </section>
  );
}
