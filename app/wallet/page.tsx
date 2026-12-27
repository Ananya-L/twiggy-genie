"use client";
import { type FormEvent, useEffect, useState } from "react";
import { send } from "../_ui/api";

export default function Wallet() {
  const [money, setMoney] = useState<number>();
  const [code, setCode] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    send("/api/wallet", "GET").then((d) => setMoney(d.balance)).catch(() => setNote("Sign in on the home page first, then come back."));
  }, []);

  function add(e: FormEvent) {
    e.preventDefault();
    send("/api/wallet", "POST", { code }).then((d) => { setMoney(d.balance); setNote("Added."); setCode(""); }).catch((err) => setNote((err as Error).message));
  }

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Wallet</h1>
      <p className="note">Demo money, not real. Try the coupon WELCOME500 or TWIGGY100.</p>
      {money !== undefined && <p><strong>Balance: ₹{money}</strong></p>}
      {note && <p className="notice" role="status">{note}</p>}
      <form className="stack" onSubmit={add}>
        <input aria-label="Coupon code" placeholder="Coupon code" maxLength={30} required value={code} onChange={(e) => setCode(e.target.value)} />
        <button>Add coupon</button>
      </form>
    </main>
  );
}
