"use client";
import { useEffect, useState } from "react";
import { send } from "../_ui/api";

type Restaurant = { restaurant_id: string; name: string; cuisine: string };

/** The host picks a restaurant and gets a link to share. */
export default function StartGroup() {
  const [list, setList] = useState<Restaurant[]>();
  const [note, setNote] = useState("");

  useEffect(() => {
    send("/api/restaurants", "GET").then((d) => setList(d.restaurants))
      .catch(() => setNote("Sign in on the home page first, then come back."));
  }, []);

  const start = (id: string) => send("/api/group", "POST", { restaurant_id: id })
    .then((d) => location.assign(`/group/${d.code}`)).catch((e) => setNote((e as Error).message));

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>Start a group order</h1>
      <p className="note">Pick a restaurant, share the link, and friends add their own dishes. Each friend&apos;s diet and allergies are checked.</p>
      {note && <p className="notice" role="status">{note}</p>}
      {!list && !note && <p className="note">Loading restaurants…</p>}
      <div className="places">
        {list?.map((r) => (
          <button key={r.restaurant_id} className="place" onClick={() => start(r.restaurant_id)}>
            <strong>{r.name}</strong>
            <span>{r.cuisine}</span>
          </button>
        ))}
      </div>
    </main>
  );
}
