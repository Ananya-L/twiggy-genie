"use client";
import { type FormEvent, useCallback, useEffect, useState } from "react";
import { send } from "../../_ui/api";

/** "Let this assistant order for you?" Nothing is granted until the person presses Allow. */
export default function Authorize() {
  const [asked, setAsked] = useState<URLSearchParams>();
  const [client, setClient] = useState<{ name: string; signed_in: boolean }>();
  const [note, setNote] = useState("");

  const load = useCallback((q: URLSearchParams) =>
    send(`/api/oauth/approve?${new URLSearchParams({ client_id: q.get("client_id") ?? "", redirect_uri: q.get("redirect_uri") ?? "" })}`, "GET")
      .then(setClient).catch((e) => setNote((e as Error).message)), []);

  useEffect(() => {
    const q = new URLSearchParams(location.search);
    if (q.get("response_type") !== "code" || q.get("code_challenge_method") !== "S256" || !q.get("code_challenge")) {
      setNote("This sign-in link is not complete.");
      return;
    }
    setAsked(q);
    void load(q);
  }, [load]);

  const answer = (allow: boolean) => send("/api/oauth/approve", "POST", {
    client_id: asked!.get("client_id"), redirect_uri: asked!.get("redirect_uri"),
    state: asked!.get("state") ?? undefined, code_challenge: asked!.get("code_challenge"), allow,
  }).then((d) => location.assign(d.redirect)).catch((e) => setNote((e as Error).message));

  function signIn(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    send("/api/auth/login", "POST", { email: form.get("email"), password: form.get("password") })
      .then(() => load(asked!)).catch((err) => setNote((err as Error).message));
  }

  return (
    <main className="pane">
      <h1>Connect an assistant</h1>
      {note && <p className="notice" role="status">{note}</p>}
      {!client && !note && <p className="note">Loading…</p>}
      {client && asked && (
        <div className="card">
          <p><strong>{client.name}</strong> wants to search, fill your cart and order for you.</p>
          <p className="note">It will send you back to <code>{asked.get("redirect_uri")}</code>. Allow only if you started this.</p>
          {client.signed_in ? (
            <p className="actions">
              <button onClick={() => answer(true)}>Allow</button>
              <button className="quiet" onClick={() => answer(false)}>Refuse</button>
            </p>
          ) : (
            <form className="stack" onSubmit={signIn}>
              <p>Sign in to continue.</p>
              <input name="email" type="email" required placeholder="Email" aria-label="Email" autoComplete="email" />
              <input name="password" type="password" required placeholder="Password" aria-label="Password" autoComplete="current-password" />
              <button>Sign in</button>
              <button type="button" className="quiet" onClick={() => send("/api/auth/demo", "POST").then(() => load(asked)).catch((e) => setNote((e as Error).message))}>Use a demo account</button>
            </form>
          )}
        </div>
      )}
    </main>
  );
}
