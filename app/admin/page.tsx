"use client";
import { type FormEvent, useState } from "react";

type Row = { name: string; count: number; money: number };
type Stats = { users: number; orders: number; cancelled: number; sales: number; byCity: Row[]; top: Row[] };

export default function Admin() {
  const [key, setKey] = useState("");
  const [stats, setStats] = useState<Stats>();
  const [note, setNote] = useState("");

  async function open(e: FormEvent) {
    e.preventDefault();
    const response = await fetch("/api/admin", { headers: { "x-admin-key": key } });
    const data = await response.json();
    setStats(response.ok ? data : undefined);
    setNote(response.ok ? "" : data.error);
  }
  const table = (title: string, rows: Row[]) => (
    <>
      <h2>{title}</h2>
      {rows.map((r) => <div className="row" key={r.name}><span>{r.name}</span><span className="note">{r.count} orders, ₹{r.money}</span></div>)}
    </>
  );

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Admin</h1>
      <form className="stack" onSubmit={open}>
        <input type="password" aria-label="Admin key" placeholder="Admin key" required value={key} onChange={(e) => setKey(e.target.value)} />
        <button>Show totals</button>
      </form>
      {note && <p className="notice" role="status">{note}</p>}
      {stats && (
        <>
          <p><strong>{stats.users}</strong> accounts, <strong>{stats.orders}</strong> orders, <strong>{stats.cancelled}</strong> cancelled, <strong>₹{stats.sales}</strong> in sales</p>
          {table("By city", stats.byCity)}
          {table("Busiest restaurants", stats.top)}
        </>
      )}
    </main>
  );
}
