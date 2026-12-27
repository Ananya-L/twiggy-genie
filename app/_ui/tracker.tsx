import { useEffect, useRef, useState } from "react";

type Order = {
  order_id: string; status: string; restaurant_name: string; total: number; eta_minutes: number; placed_at: string;
  items: { dish_id: string; name: string; quantity: number }[];
};

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const LABELS = ["Placed", "Accepted", "Preparing", "On the way", "Delivered"];
const CANCEL_MS = 120_000;

/** Live status pushed by the server. It sits outside the chat history, so it never affects a "yes". */
export function Tracker({ paused, refresh, onCancel }: { paused: boolean; refresh?: number; onCancel: () => void }) {
  const [order, setOrder] = useState<Order | null>(null);

  const card = useRef<HTMLDivElement>(null);
  // The status arrives after the reply has scrolled, so bring the card into view when it changes.
  useEffect(() => { card.current?.scrollIntoView({ block: "nearest" }); }, [order?.status]);

  // Reconnect after every chat turn, which is when an order can appear or be cancelled.
  useEffect(() => {
    if (paused) return;
    const events = new EventSource("/api/orders/events");
    events.onmessage = (event) => {
      const next = JSON.parse(event.data) as Order | null;
      setOrder(next);
      if (!next || next.status === "DELIVERED" || next.status === "CANCELLED") events.close();
    };
    return () => events.close();
  }, [paused, refresh]);

  if (!order) return null;
  const at = STEPS.indexOf(order.status);
  const canCancel = (order.status === "SCHEDULED" || (at >= 0 && at < 2)) && Date.now() - Date.parse(order.placed_at) < CANCEL_MS;
  return (
    <div className="card tracker" role="status" ref={card}>
      <div className="row">
        <strong>{order.status === "CANCELLED" ? "Order cancelled" : order.status === "SCHEDULED" ? "Order booked for later" : `Order ${LABELS[at].toLowerCase()}`}</strong>
        <span className="note">{order.restaurant_name} · ₹{order.total}</span>
      </div>
      <p className="note">{order.items.map((i) => `${i.quantity} × ${i.name}`).join(", ")}</p>
      {order.status !== "CANCELLED" && order.status !== "SCHEDULED" && (
        <ol className="steps">{LABELS.map((label, i) => <li key={label} className={i <= at ? "on" : ""}>{label}</li>)}</ol>
      )}
      {canCancel && <button className="quiet small" onClick={onCancel}>Cancel order</button>}
    </div>
  );
}
