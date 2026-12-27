"use client";
import { type FormEvent, useEffect, useState } from "react";
import { send } from "../_ui/api";

type Checkout = new (options: object) => { open(): void };

// Razorpay's own window, loaded only when someone chooses to pay. Card numbers never touch our server.
const load = () => new Promise<Checkout>((resolve, reject) => {
  const ready = () => (window as never as { Razorpay?: Checkout }).Razorpay;
  if (ready()) return resolve(ready()!);
  const script = document.createElement("script");
  script.src = "https://checkout.razorpay.com/v1/checkout.js";
  script.onload = () => resolve(ready()!);
  script.onerror = () => reject(new Error("Could not load the payment window."));
  document.body.append(script);
});

export default function Wallet() {
  const [money, setMoney] = useState<number>();
  const [cards, setCards] = useState(false);
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    send("/api/wallet", "GET").then((d) => { setMoney(d.balance); setCards(Boolean(d.cards)); }).catch(() => setNote("Sign in on the home page first, then come back."));
  }, []);

  function add(e: FormEvent) {
    e.preventDefault();
    send("/api/wallet", "POST", { code }).then((d) => { setMoney(d.balance); setNote("Added."); setCode(""); }).catch((err) => setNote((err as Error).message));
  }

  async function pay(rupees: number) {
    try {
      const order = await send("/api/wallet/topup", "POST", { rupees });
      const Razorpay = await load();
      new Razorpay({
        key: order.key, order_id: order.order_id, amount: order.amount, currency: "INR", name: "Twiggy Genie (test mode)",
        handler: (paid: object) => send("/api/wallet/topup", "POST", paid)
          .then((d) => { setMoney(d.balance); setNote("Payment checked and added."); }).catch((err) => setNote((err as Error).message)),
      }).open();
    } catch (err) {
      setNote((err as Error).message);
    }
  }

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Wallet</h1>
      <p className="note">Pretend money only. Try the coupon WELCOME500 or TWIGGY100.</p>
      {money !== undefined && <p><strong>Balance: ₹{money}</strong></p>}
      {note && <p className="notice" role="status">{note}</p>}
      {cards && (
        <>
          <h2>Add by card or UPI</h2>
          <p className="note">Razorpay test mode: use a Razorpay test card. No real money moves.</p>
          <p className="actions">{[100, 500, 1000].map((n) => <button key={n} className="small" onClick={() => pay(n)}>Add ₹{n}</button>)}</p>
        </>
      )}
      <h2>Add by coupon</h2>
      <form className="stack" onSubmit={add}>
        <input aria-label="Coupon code" placeholder="Coupon code" maxLength={30} required value={code} onChange={(e) => setCode(e.target.value)} />
        <button>Add coupon</button>
      </form>
    </main>
  );
}
