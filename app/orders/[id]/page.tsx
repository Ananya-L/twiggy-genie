"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { send } from "../../_ui/api";

type Order = {
  status: string; restaurant_name: string; total: number; eta_minutes: number; address: string; placed_at: string;
  items: { dish_id: string; name: string; quantity: number; unit_price: number }[];
};

const STEPS = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const label = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replaceAll("_", " ");

/** One order: where it is now, and what was on it. */
export default function Receipt() {
  const { id } = useParams<{ id: string }>();
  const [order, setOrder] = useState<Order>();
  const [note, setNote] = useState("");

  useEffect(() => {
    const load = () => send(`/api/orders/${id}`, "GET").then(setOrder).catch(() => setNote("Sign in to see this order, or check the link."));
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [id]);

  if (!order) return <main className="pane"><p><a href="/">Back to Twiggy</a></p><p className="note" role="status">{note || "Loading…"}</p></main>;
  const at = STEPS.indexOf(order.status);

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>{order.restaurant_name}</h1>
      <p className="note">Ordered {new Date(order.placed_at).toLocaleString()}, about {order.eta_minutes} min to {order.address}</p>

      {order.status === "CANCELLED" ? <p className="rule">This order was cancelled.</p> : (
        <ol className="steps" aria-label="Order progress">
          {STEPS.map((s, i) => (
            <li key={s} className={`${i <= at ? "done" : ""} ${i === at ? "now" : ""}`} aria-current={i === at ? "step" : undefined}>{label(s)}</li>
          ))}
        </ol>
      )}

      <div className="card">
        {order.items.map((i) => <div className="row" key={i.dish_id}><span>{i.quantity} × {i.name}</span><span>₹{i.unit_price * i.quantity}</span></div>)}
        <div className="row total"><strong>Total</strong><strong>₹{order.total}</strong></div>
      </div>
      <button className="quiet small" onClick={() => window.print()}>Print this receipt</button>
    </main>
  );
}
