"use client";
import { useEffect, useState } from "react";
import { send } from "../_ui/api";

type Event = { action: string; detail: string; at: string };

export default function Activity() {
  const [events, setEvents] = useState<Event[]>();
  const [note, setNote] = useState("");
  useEffect(() => {
    send("/api/activity", "GET").then((d) => setEvents(d.events)).catch(() => setNote("Sign in on the home page first, then come back."));
  }, []);

  return (
    <main className="pane">
      <p><a href="/">Back to Twiggy</a></p>
      <h1>My activity</h1>
      <p className="note">Orders and address changes on this account, newest first.</p>
      {note && <p className="notice" role="status">{note}</p>}
      {!events && !note && <p className="note">Loading…</p>}
      {events?.length === 0 && <p className="note">Nothing yet.</p>}
      {events?.map((e) => (
        <div className="row" key={`${e.at}-${e.action}`}>
          <span><strong>{e.action}</strong>: {e.detail}</span>
          <span className="note">{new Date(e.at).toLocaleString()}</span>
        </div>
      ))}
    </main>
  );
}
