import { useState } from "react";
import type { Cart, Item } from "./api";

type Preview = { confirmation_id: string; total: number; eta_minutes: number; address: string; reasons?: string[] };

async function call(path: string, body?: unknown, method = "POST") {
  const res = await fetch(path, { method, headers: body ? { "content-type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  return res.json().catch(() => ({ ok: false }));
}

/** The cart, with its own preview step, so an order can be placed without typing. */
export function CartPanel({ cart, onChange }: { cart?: Cart; onChange: () => void }) {
  const [preview, setPreview] = useState<Preview>();
  const [later, setLater] = useState(0);
  const [wallet, setWallet] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNote("");
    await work();
    setBusy(false);
    onChange();
  }

  const quantity = (item: Item, value: number) => run(async () => {
    setPreview(undefined);
    const data = await call("/api/cart/items", { dish_id: item.dish_id, quantity: value, mode: "set" });
    if (!data.ok) setNote(data.message ?? "Could not change that.");
  });

  const review = () => run(async () => {
    const data = await call("/api/orders/preview");
    if (data.ok) setPreview(data);
    else setNote(data.message ?? "Could not preview.");
  });

  const place = () => run(async () => {
    const data = await call("/api/orders", { confirmation_id: preview!.confirmation_id, later_minutes: later, use_wallet: wallet });
    if (data.status === "needs_second_confirmation") {
      setPreview({ ...preview!, confirmation_id: data.confirmation_id });
      setNote("Nothing ordered yet. This is over your limit, so press Place order once more.");
    } else {
      setPreview(undefined);
      setNote(data.ok ? (later ? "Order booked. See it under Orders." : "Order placed. Track it in the chat.") : (data.message ?? "Could not place the order."));
    }
  });

  return (
    <div className="card cart">
      <h2>Your cart</h2>
      {!cart?.items.length && <p className="note">Empty. Ask Genie, or add a dish from the menu.</p>}
      {cart?.items.length ? (
        <>
          <p className="note">{cart.restaurant_name}</p>
          {cart.items.map((i) => (
            <div className="line" key={i.dish_id}>
              <span>{i.name}</span>
              <span className="stepper">
                <button aria-label={`One less ${i.name}`} disabled={busy} onClick={() => quantity(i, i.quantity - 1)}>−</button>
                <b>{i.quantity}</b>
                <button aria-label={`One more ${i.name}`} disabled={busy} onClick={() => quantity(i, i.quantity + 1)}>+</button>
              </span>
              <span className="price">₹{i.line_total}</span>
            </div>
          ))}
          <div className="row total"><strong>Total</strong><strong>₹{cart.total}</strong></div>
          <p className="note">About {cart.eta_minutes} min</p>
          {cart.requires_second_confirmation && <p className="rule">Over your limit: we will ask twice.</p>}
          {preview && preview.total === cart.total ? (
            <>
              <p className="note">Deliver to {preview.address}. Is this right?</p>
              <label className="note">When{" "}
                <select value={later} onChange={(e) => setLater(Number(e.target.value))}>
                  <option value={0}>Now</option><option value={60}>In 1 hour</option><option value={120}>In 2 hours</option><option value={240}>In 4 hours</option>
                </select>
              </label>
              <label className="note aloud"><input type="checkbox" checked={wallet} onChange={(e) => setWallet(e.target.checked)} /> Pay from <a href="/wallet">wallet</a></label>
              <button className="wide" disabled={busy} onClick={place}>Place order · ₹{preview.total}</button>
            </>
          ) : <button className="wide" disabled={busy} onClick={review}>Review order</button>}
        </>
      ) : null}
      {note && <p className="notice" role="status">{note}</p>}
    </div>
  );
}
