"use client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { send } from "../_ui/api";

type Address = { id: string; label: string; address: string; city: string };

const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Pune", "Hyderabad", "Chennai"];

export default function Addresses() {
  const [list, setList] = useState<Address[]>();
  const [form, setForm] = useState({ label: "", address: "", city: CITIES[0] });
  const [note, setNote] = useState("");
  const load = useCallback(() => send("/api/addresses", "GET").then((d) => setList(d.addresses)).catch(() => setNote("Sign in on the home page first, then come back.")), []);
  useEffect(() => { void load(); }, [load]);

  const change = (body: object, done: string) => send("/api/addresses", "POST", body)
    .then(() => { setNote(done); return load(); }).catch((e) => setNote((e as Error).message));

  function save(e: FormEvent) {
    e.preventDefault();
    void change(form, "Saved.");
    setForm({ ...form, label: "", address: "" });
  }

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Saved addresses</h1>
      {note && <p className="notice" role="status">{note}</p>}
      {list?.length === 0 && <p className="note">No saved addresses yet.</p>}
      {list?.map((a) => (
        <div className="row" key={a.id}>
          <span><strong>{a.label}</strong>: {a.address}, {a.city} <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${a.address}, ${a.city}`)}`} target="_blank" rel="noreferrer">View on map</a></span>
          <span className="actions">
            <button className="small" onClick={() => change({ use: a.id }, `Now delivering to ${a.label}.`)}>Deliver here</button>
            <button className="quiet small" onClick={() => change({ remove: a.id }, "Removed.")}>Remove</button>
          </span>
        </div>
      ))}
      <form className="stack" onSubmit={save}>
        <input aria-label="Name for this address" placeholder="Home, Office…" maxLength={20} required value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} />
        <input aria-label="Address" placeholder="Flat, street, area" maxLength={120} required value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        <select aria-label="City" value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
        <button>Save address</button>
      </form>
    </main>
  );
}
